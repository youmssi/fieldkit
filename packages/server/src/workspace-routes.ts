/**
 * The routes a workspace's members use (DNK-97 to DNK-100): its forms in the editor, XLSForm
 * workbooks, its own brand and domains, and its forms' responses. Registered by `app()`.
 */
import { contractOf, draftFromXlsForm, readContract, xlsFormOf } from '@donka/fieldkit-core';
import { randomBytes } from 'node:crypto';

import { type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import { BrandError, brandCss, PREVIEW, readBrand, readLogo, type Brand } from './brand.ts';

import { responsesCsv } from './csv.ts';
import {
  DOMAIN,
  DomainTaken,
  DraftRefused,
  FORM_KEY,
  KeyTaken,
  type Domain,
  type ResponseFilter,
  type Store,
} from './stored.ts';

import { readXlsForm, WorkbookRefused, writeXlsForm, XLSX_MAX_BYTES } from './xlsx.ts';
import type { Server, WorkspaceShared } from './app.ts';
import { isObject, type Json } from './json.ts';

// XLSForm (DNK-72): a KoboToolbox or ODK workbook becomes a draft; a form goes out as one.
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A key like the editor draws for a new form. */
function randomKey(): string {
  return `form-${randomBytes(4).toString('hex').slice(0, 6)}`;
}

/** A form as an XLSForm workbook, for KoboToolbox or ODK. */
export async function workbook(contract: unknown, key: string): Promise<Response> {
  const { form, unsupported } = xlsFormOf(contract, key);
  const bytes = await writeXlsForm(form, unsupported);
  return new Response(bytes, {
    headers: {
      'Content-Type': XLSX,
      'Content-Disposition': `attachment; filename="${key}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}

/** The DNS TXT record that proves a domain: its name, and the value it must hold. */
export function proofOf(domain: string, token: string): { name: string; value: string } {
  return { name: `_fieldkit.${domain}`, value: `fieldkit-verify=${token}` };
}

export function workspaceRoutes(
  server: Server,
  { config, accounts, stored, configured, resolveTxt }: WorkspaceShared,
): void {
  // The editor (DNK-97): members of a workspace, owners and editors, build its forms.
  const editorBody = bodyLimit({
    maxSize: 256 * 1024,
    onError: (context) => context.json({ error: 'too_large' }, 413),
  });

  /** The member acting on the workspace, or the answer that refuses them. */
  async function editor(context: Context): Promise<{ user: string; workspace: string; store: Store } | Response> {
    if (accounts === null || stored === null) {
      return context.json({ error: 'not_found' }, 404);
    }
    // A change comes only from Fieldkit's own page: another site cannot act with its cookie.
    const origin = context.req.header('origin');
    if (
      context.req.method !== 'GET' &&
      origin !== undefined &&
      origin !== new URL(config.accounts?.publicUrl ?? context.req.url).origin
    ) {
      return context.json({ error: 'forbidden' }, 403);
    }
    const session = await accounts.auth.api.getSession({ headers: context.req.raw.headers }).catch(() => null);
    if (session === null) {
      return context.json({ error: 'unauthorized' }, 401);
    }
    const workspace = context.req.param('workspace') ?? '';
    if (!(await stored.canEdit(workspace, session.user.id))) {
      return context.json({ error: 'forbidden' }, 403);
    }
    return { user: session.user.id, workspace, store: stored };
  }

  /** Whether the server's own settings already use a key. */
  async function reserved(key: string): Promise<boolean> {
    return (await configured()).some((form) => form.key === key);
  }

  async function bodyOf(context: Context): Promise<Json | null> {
    try {
      const body: unknown = await context.req.json();
      return isObject(body) ? body : null;
    } catch {
      return null;
    }
  }

  function refused(context: Context, error: unknown): Response {
    if (error instanceof KeyTaken) {
      return context.json({ error: 'key_taken' }, 409);
    }
    if (error instanceof DraftRefused) {
      return context.json({ error: error.message, problems: error.problems }, 422);
    }
    throw error;
  }

  server.get('/api/workspaces/:workspace/forms', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    return context.json({ forms: await member.store.list(member.workspace) });
  });

  server.post('/api/workspaces/:workspace/forms', editorBody, async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const body = await bodyOf(context);
    if (body === null || typeof body.key !== 'string') {
      return context.json({ error: 'invalid' }, 400);
    }
    if (FORM_KEY.test(body.key) && (await reserved(body.key))) {
      return context.json({ error: 'key_taken' }, 409);
    }
    try {
      return context.json(await member.store.create(member.workspace, member.user, body.key, body.contract), 201);
    } catch (error) {
      return refused(context, error);
    }
  });

  server.post(
    '/api/workspaces/:workspace/forms/import',
    bodyLimit({ maxSize: XLSX_MAX_BYTES, onError: (context) => context.json({ error: 'too_large' }, 413) }),
    async (context) => {
      const member = await editor(context);
      if (member instanceof Response) {
        return member;
      }
      let imported;
      try {
        imported = draftFromXlsForm(await readXlsForm(new Uint8Array(await context.req.arrayBuffer())));
      } catch (error) {
        if (error instanceof WorkbookRefused) {
          return context.json({ error: error.message }, error.message === 'too_large' ? 413 : 422);
        }
        throw error;
      }
      const contract = contractOf(imported.draft);
      // The form's id names it when it can; another key is drawn when it cannot or is taken.
      const wanted = (imported.formId ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const keys = [FORM_KEY.test(wanted) ? wanted : null, randomKey(), randomKey()].filter(
        (key): key is string => key !== null,
      );
      for (const key of keys) {
        if (await reserved(key)) {
          continue;
        }
        try {
          const form = await member.store.create(member.workspace, member.user, key, contract);
          return context.json({ form, unsupported: imported.unsupported }, 201);
        } catch (error) {
          if (!(error instanceof KeyTaken)) {
            return refused(context, error);
          }
        }
      }
      return context.json({ error: 'key_taken' }, 409);
    },
  );

  server.get('/api/workspaces/:workspace/forms/:id/xlsform', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const form = await member.store.get(member.workspace, context.req.param('id'));
    return form === null ? context.json({ error: 'not_found' }, 404) : workbook(form.contract, form.key);
  });

  server.get('/api/workspaces/:workspace/forms/:id', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const form = await member.store.get(member.workspace, context.req.param('id'));
    return form === null ? context.json({ error: 'not_found' }, 404) : context.json(form);
  });

  server.put('/api/workspaces/:workspace/forms/:id', editorBody, async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const body = await bodyOf(context);
    if (body === null || (body.key !== undefined && typeof body.key !== 'string')) {
      return context.json({ error: 'invalid' }, 400);
    }
    const key = typeof body.key === 'string' ? body.key : undefined;
    if (body.retentionDays !== undefined && typeof body.retentionDays !== 'number') {
      return context.json({ error: 'invalid' }, 400);
    }
    const retentionDays = typeof body.retentionDays === 'number' ? body.retentionDays : undefined;
    if (key !== undefined && FORM_KEY.test(key) && (await reserved(key))) {
      return context.json({ error: 'key_taken' }, 409);
    }
    try {
      const form = await member.store.save(member.workspace, member.user, context.req.param('id'), {
        contract: body.contract,
        ...(key === undefined ? {} : { key }),
        ...(retentionDays === undefined ? {} : { retentionDays }),
      });
      return form === null ? context.json({ error: 'not_found' }, 404) : context.json(form);
    } catch (error) {
      return refused(context, error);
    }
  });

  // The workspace's own brand (DNK-100): its members see it and preview a change; only its
  // owners save it. Its forms then carry it; the rest of the portal keeps the installation's.
  const brandBody = bodyLimit({
    maxSize: 1024 * 1024,
    onError: (context) => context.json({ error: 'too_large' }, 413),
  });

  /** A brand as sent by the owner's page, read as the server would keep it. */
  function brandFrom(body: Json | null): { brand: Brand } | { reason: string } {
    try {
      return { brand: readBrand(body?.brand) };
    } catch (error) {
      if (error instanceof BrandError) {
        return { reason: error.message };
      }
      throw error;
    }
  }

  server.get('/api/workspaces/:workspace/brand', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const kept = await member.store.brand(member.workspace);
    return context.json({
      brand: kept === null ? null : readBrand(kept.brand),
      logo: kept?.logo ? `data:${kept.logo.type};base64,${Buffer.from(kept.logo.body).toString('base64')}` : null,
      owner: await member.store.isOwner(member.workspace, member.user),
    });
  });

  server.post('/api/workspaces/:workspace/brand/preview', editorBody, async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const read = brandFrom(await bodyOf(context));
    return 'reason' in read
      ? context.json({ error: 'brand_refused', reason: read.reason }, 422)
      : context.json({ css: brandCss(read.brand, PREVIEW) });
  });

  server.put('/api/workspaces/:workspace/brand', brandBody, async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    if (!(await member.store.isOwner(member.workspace, member.user))) {
      return context.json({ error: 'forbidden' }, 403);
    }
    const body = await bodyOf(context);
    const read = brandFrom(body);
    if ('reason' in read) {
      return context.json({ error: 'brand_refused', reason: read.reason }, 422);
    }
    let logo: { body: Uint8Array; type: string } | null | undefined;
    try {
      logo = body?.logo === undefined ? undefined : body.logo === null ? null : readLogo(body.logo);
    } catch (error) {
      if (error instanceof BrandError) {
        return context.json({ error: 'brand_refused', reason: error.message }, 422);
      }
      throw error;
    }
    await member.store.saveBrand(member.workspace, member.user, { ...read.brand }, logo);
    return context.json({ brand: read.brand });
  });

  server.delete('/api/workspaces/:workspace/brand', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    if (!(await member.store.isOwner(member.workspace, member.user))) {
      return context.json({ error: 'forbidden' }, 403);
    }
    await member.store.removeBrand(member.workspace, member.user);
    return context.body(null, 204);
  });

  // A workspace's own domains (DNK-99): its owners add one, prove it with a DNS TXT record,
  // and point it at Fieldkit; Caddy then obtains its certificate through `/api/tls/ask`.
  async function domainOwner(context: Context): Promise<{ user: string; workspace: string; store: Store } | Response> {
    if (config.customDomains === null) {
      return context.json({ error: 'not_found' }, 404);
    }
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    return (await member.store.isOwner(member.workspace, member.user))
      ? member
      : context.json({ error: 'forbidden' }, 403);
  }

  function domainView(domain: Domain) {
    return { domain: domain.domain, verified: domain.verified, proof: proofOf(domain.domain, domain.token) };
  }

  server.get('/api/workspaces/:workspace/domains', async (context) => {
    const owner = await domainOwner(context);
    if (owner instanceof Response) {
      return owner;
    }
    return context.json({
      target: config.customDomains?.target ?? null,
      domains: (await owner.store.domains(owner.workspace)).map(domainView),
    });
  });

  server.post('/api/workspaces/:workspace/domains', editorBody, async (context) => {
    const owner = await domainOwner(context);
    if (owner instanceof Response) {
      return owner;
    }
    const body = await bodyOf(context);
    const domain = typeof body?.domain === 'string' ? body.domain.trim().toLowerCase().replace(/\.$/, '') : '';
    if (!DOMAIN.test(domain) || config.publicHosts.includes(domain) || domain === config.customDomains?.target) {
      return context.json({ error: 'invalid_domain' }, 400);
    }
    try {
      return context.json(domainView(await owner.store.addDomain(owner.workspace, owner.user, domain)), 201);
    } catch (error) {
      if (error instanceof DomainTaken) {
        return context.json({ error: 'domain_taken' }, 409);
      }
      throw error;
    }
  });

  server.post('/api/workspaces/:workspace/domains/:domain/verify', async (context) => {
    const owner = await domainOwner(context);
    if (owner instanceof Response) {
      return owner;
    }
    const found = (await owner.store.domains(owner.workspace)).find(
      (domain) => domain.domain === context.req.param('domain'),
    );
    if (found === undefined) {
      return context.json({ error: 'not_found' }, 404);
    }
    const proof = proofOf(found.domain, found.token);
    const records = await resolveTxt(proof.name).catch(() => []);
    if (!records.some((parts) => parts.join('') === proof.value)) {
      return context.json({ error: 'not_proven', proof }, 422);
    }
    await owner.store.markVerified(owner.workspace, owner.user, found.domain);
    return context.json(domainView({ ...found, verified: true }));
  });

  server.delete('/api/workspaces/:workspace/domains/:domain', async (context) => {
    const owner = await domainOwner(context);
    if (owner instanceof Response) {
      return owner;
    }
    const removed = await owner.store.removeDomain(owner.workspace, owner.user, context.req.param('domain'));
    return removed ? context.body(null, 204) : context.json({ error: 'not_found' }, 404);
  });

  // A form's responses (DNK-98): read, opened one by one, deleted, exported; each is audited.
  const DAY = /^\d{4}-\d{2}-\d{2}$/;

  /** The filter a request names, or `null` when one of its days is not a date. */
  function filterOf(context: Context): ResponseFilter | null {
    const filter: ResponseFilter = {};
    for (const name of ['from', 'to'] as const) {
      const value = context.req.query(name);
      if (value !== undefined && value !== '') {
        if (!DAY.test(value) || Number.isNaN(Date.parse(value))) {
          return null;
        }
        filter[name] = value;
      }
    }
    const reference = context.req.query('reference')?.trim().slice(0, 32);
    if (reference !== undefined && reference !== '') {
      filter.reference = reference;
    }
    return filter;
  }

  server.get('/api/workspaces/:workspace/forms/:id/responses', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const filter = filterOf(context);
    if (filter === null) {
      return context.json({ error: 'invalid' }, 400);
    }
    const limit = Math.min(Math.max(Number(context.req.query('limit') ?? 50) || 50, 1), 100);
    const offset = Math.max(Number(context.req.query('offset') ?? 0) || 0, 0);
    const id = context.req.param('id');
    const found = await member.store.responses(
      member.workspace,
      member.user,
      id,
      filter,
      { limit, offset },
      'responses.list',
    );
    if (found === null) {
      return context.json({ error: 'not_found' }, 404);
    }
    return context.json({ ...found, contract: await member.store.latestContract(member.workspace, id) });
  });

  server.get('/api/workspaces/:workspace/forms/:id/responses.csv', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const filter = filterOf(context);
    if (filter === null) {
      return context.json({ error: 'invalid' }, 400);
    }
    const id = context.req.param('id');
    const found = await member.store.responses(
      member.workspace,
      member.user,
      id,
      filter,
      { limit: null, offset: 0 },
      'responses.export',
    );
    if (found === null) {
      return context.json({ error: 'not_found' }, 404);
    }
    const contract = await member.store.latestContract(member.workspace, id);
    let columns: string[] = [];
    try {
      // In the order the form asks them, page by page.
      columns = contract === null ? [] : readContract(contract).steps.flatMap((step) => step.fields);
    } catch {
      // A version that cannot be read gives no order: the answers' own names are the columns.
    }
    const form = await member.store.get(member.workspace, id);
    const name = `${form?.key ?? 'responses'}-${new Date().toISOString().slice(0, 10)}.csv`;
    return context.body(responsesCsv(columns, found.responses), 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
    });
  });

  server.get('/api/workspaces/:workspace/forms/:id/responses/:response', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const found = await member.store.response(
      member.workspace,
      member.user,
      context.req.param('id'),
      context.req.param('response'),
    );
    return found === null ? context.json({ error: 'not_found' }, 404) : context.json(found);
  });

  server.delete('/api/workspaces/:workspace/forms/:id/responses/:response', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const removed = await member.store.removeResponse(
      member.workspace,
      member.user,
      context.req.param('id'),
      context.req.param('response'),
    );
    return removed ? context.body(null, 204) : context.json({ error: 'not_found' }, 404);
  });

  server.post('/api/workspaces/:workspace/forms/:id/publish', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    try {
      const form = await member.store.publish(member.workspace, member.user, context.req.param('id'));
      return form === null ? context.json({ error: 'not_found' }, 404) : context.json(form);
    } catch (error) {
      return refused(context, error);
    }
  });

  server.delete('/api/workspaces/:workspace/forms/:id', async (context) => {
    const member = await editor(context);
    if (member instanceof Response) {
      return member;
    }
    const removed = await member.store.remove(member.workspace, member.user, context.req.param('id'));
    return removed ? context.body(null, 204) : context.json({ error: 'not_found' }, 404);
  });
}
