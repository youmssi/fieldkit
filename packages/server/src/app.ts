/**
 * fieldkit-server's API (ADR-009, ADR-010). It serves each form's contract, from a JSON Schema file
 * or a release published in Donka, checks submitted answers against it and returns a reference
 * code. A Donka form is decided by the Runtime and answered with only the wording Studio published
 * with the release; a form with a webhook also has each submission delivered there, signed.
 */
import {
  branchOf,
  catalogueOf,
  check,
  contractOf,
  ContractError,
  draftFromXlsForm,
  layoutOf,
  present,
  presentation,
  readContract,
  selfService,
  toRequest,
  xlsFormOf,
  type Answers,
} from '@donka/fieldkit-core';
import { randomBytes } from 'node:crypto';
import dns from 'node:dns/promises';

import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { matchedRoutes } from 'hono/route';

import type { Accounts, Agent } from './accounts.ts';
import { BrandError, brandCss, PREVIEW, readBrand, readLogo, type Brand } from './brand.ts';
import type { Config, FormSetting } from './config.ts';
import { clientAddress, isPhone, limiter, referenceCode } from './limits.ts';
import { checkContract } from './contract-check.ts';
import { servePage } from './page.ts';
import { EMBED_SCRIPT, NOT_FOUND_PAGE, publicAddress, qrSvg } from './portal.ts';
import { referenceOf, REQUEST_ID, standardError, withReference } from './request-id.ts';
import { RuntimeRefused, RuntimeUnavailable, type Runtime } from './runtime.ts';
import { responsesCsv } from './csv.ts';
import {
  DOMAIN,
  DomainTaken,
  DraftRefused,
  FORM_KEY,
  KeyTaken,
  type Consent,
  type Domain,
  type ResponseFilter,
  type Store,
} from './stored.ts';
import type { Webhooks } from './webhooks.ts';
import type { Studio } from './studio.ts';
import { readXlsForm, WorkbookRefused, writeXlsForm, XLSX_MAX_BYTES } from './xlsx.ts';

export interface Log {
  warn(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
}

export interface Dependencies {
  config: Config;
  /** The Donka Runtime; `null` when no form comes from Donka. */
  runtime: Runtime | null;
  /** Webhook delivery; `null` when no form has a webhook. */
  webhooks: Webhooks | null;
  /** Studio's intake route (DNK-93); `null` when Studio receives no request. */
  studio?: Studio | null;
  log: Log;
  /** Sign-in and workspaces; `null` when no database is configured. */
  accounts?: Accounts | null;
  /** Forms built in the editor (DNK-97); `null` when no database is configured. */
  stored?: Store | null;
  /** The address of the connection the request came on (the adapter's socket). */
  remote: (context: Context) => string | undefined;
  /** Reads a domain's TXT records, to prove an owner's domain (DNK-99). */
  resolveTxt?: (name: string) => Promise<string[][]>;
}

/** The DNS TXT record that proves a domain: its name, and the value it must hold. */
export function proofOf(domain: string, token: string): { name: string; value: string } {
  return { name: `_fieldkit.${domain}`, value: `fieldkit-verify=${token}` };
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function answersOf(body: unknown): Answers | null {
  if (!isObject(body) || !isObject(body.answers)) {
    return null;
  }
  const answers: Answers = {};
  const scalar = (value: unknown): value is string | number => typeof value === 'string' || typeof value === 'number';
  for (const [path, value] of Object.entries(body.answers)) {
    if (scalar(value) || typeof value === 'boolean') {
      answers[path] = value;
    } else if (Array.isArray(value) && value.length <= 100 && value.every(scalar)) {
      // The choices of a multiple-choice question.
      answers[path] = value;
    } else if (value !== null && value !== undefined) {
      return null;
    }
  }
  return answers;
}

/** The answer naming the applicant's branch, when the form asks for one (DNK-81). */
function branchAnswer(contract: unknown, answers: Answers): string | null {
  const field = branchOf(contract);
  if (field === null) {
    return null;
  }
  const value = answers[field];
  return typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, 200) : null;
}

/** The key of a form listed by a catalogue: its decision's path, without `.json`, in dashes. */
export function keyOf(decision: string): string {
  return decision
    .replace(/\.json$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

/**
 * The template of the route that answered: the first matched route registered for a method, since
 * middleware (`use`, method ALL) passes on and a handler answers. After `next`, Hono 5 gives the
 * route index back to the middleware, so the index cannot tell. Without one (nothing answered),
 * the last route matched.
 */
function answeringRoute(context: Context): string {
  const routes = matchedRoutes(context);
  return (routes.find((route) => route.method !== 'ALL') ?? routes.at(-1))?.path ?? '';
}

export function app({
  config,
  runtime,
  webhooks,
  studio = null,
  log,
  remote,
  accounts = null,
  stored = null,
  resolveTxt = (name) => dns.resolveTxt(name),
}: Dependencies) {
  // `portal`: the workspace whose own domain the request names, or `null` (DNK-99).
  const server = new Hono<{ Variables: { portal: string | null; requestId: string } }>();
  const budget = limiter(config.rateLimit);

  // Every request has a reference (DNK-116): sent back, in its log line and error body, and
  // passed to the Runtime and Studio when they are called for it.
  server.use(async (context, next) => {
    const id = referenceOf(context.req.header(REQUEST_ID));
    context.set('requestId', id);
    const started = performance.now();
    await withReference(id, next);
    const status = context.res.status;
    if (status >= 400 && (context.res.headers.get('content-type') ?? '').startsWith('application/json')) {
      const body: unknown = await context.res
        .clone()
        .json()
        .catch(() => null);
      const completed = standardError(body, status, id);
      if (completed !== null) {
        const headers = new Headers(context.res.headers);
        headers.delete('content-length');
        context.res = new Response(JSON.stringify(completed), { status, headers });
      }
    }
    context.res.headers.set(REQUEST_ID, id);
    log.info('request', {
      method: context.req.method,
      // The route that answered, never the path itself: no form answer or id from the path.
      route: answeringRoute(context),
      status,
      durationMs: Math.round(performance.now() - started),
      requestId: id,
    });
  });

  /**
   * The forms set by hand, then each decision a Donka project lists in its portal catalogue.
   * The Runtime's rules document is cached, so this follows Studio within the contract's time
   * to live. A decision already set by hand keeps its own key and settings.
   */
  async function settings(portal: string | null = null): Promise<FormSetting[]> {
    // On a workspace's own domain, only that workspace's published forms.
    const listed = portal === null ? await configured() : [];
    const taken = new Set(listed.map((form) => form.key));
    // Then the forms published from the editor; one whose key the settings took is not served.
    if (stored !== null) {
      try {
        for (const form of await stored.published()) {
          if (portal !== null && form.workspace !== portal) {
            continue;
          }
          if (taken.has(form.key)) {
            log.warn('editor form skipped: its key is taken', { key: form.key });
            continue;
          }
          taken.add(form.key);
          listed.push({
            key: form.key,
            source: { kind: 'file', path: `editor:${form.key}`, contract: form.contract },
            webhook: null,
            layout: null,
            closed: null,
            // A form built in the editor may be embedded on any site served over HTTPS.
            embed: ['https:'],
            stored: { id: form.id, version: form.version },
          });
        }
      } catch (error) {
        log.warn('editor forms unavailable', { error: String(error) });
      }
    }
    return listed;
  }

  /** The forms the server's settings name: set by hand, then listed by a Donka catalogue. */
  async function configured(): Promise<FormSetting[]> {
    const listed = [...config.forms];
    const taken = new Set(listed.map((form) => form.key));
    const sources = new Set(
      listed.flatMap((form) =>
        form.source.kind === 'donka' ? [`${form.source.project}/${form.source.decision}`] : [],
      ),
    );
    for (const catalogue of config.catalogues) {
      if (runtime === null) {
        break;
      }
      let decisions: string[];
      try {
        decisions = await runtime.decisions(catalogue.project);
      } catch (error) {
        log.warn('catalogue unavailable', { project: catalogue.project, error: String(error) });
        continue;
      }
      for (const decision of decisions) {
        const source = { kind: 'donka' as const, project: catalogue.project, decision };
        if (sources.has(`${source.project}/${decision}`)) {
          continue;
        }
        if (catalogueOf(await runtime.contract(source)) === null) {
          continue;
        }
        const key = keyOf(decision);
        if (key === '' || taken.has(key)) {
          log.warn('catalogue form skipped: its key is taken', { project: catalogue.project, decision, key });
          continue;
        }
        taken.add(key);
        listed.push({
          key,
          source,
          webhook: catalogue.webhook,
          layout: catalogue.layout,
          closed: catalogue.closed,
          embed: catalogue.embed,
        });
      }
    }
    return listed;
  }

  async function find(key: string, portal: string | null = null): Promise<FormSetting | undefined> {
    return (await settings(portal)).find((form) => form.key === key);
  }

  server.use(async (context, next) => {
    await next();
    if (!context.res.headers.has('Cache-Control')) {
      context.header('Cache-Control', 'no-store');
    }
    context.header('X-Content-Type-Options', 'nosniff');
    context.header('Referrer-Policy', 'no-referrer');
  });

  const addressOf = (context: Context) =>
    publicAddress(
      context.req.url,
      {
        host: context.req.header('host'),
        forwardedHost: context.req.header('x-forwarded-host'),
        forwardedProto: context.req.header('x-forwarded-proto'),
      },
      remote(context),
      config.trustedProxies,
    );

  server.get('/api/health', (context) => context.json({ status: 'ok' }));

  // The routes every Donka service answers (DNK-116), asked from inside like `/api/health`.
  server.get('/health', (context) => context.text('ok'));
  server.get('/ready', async (context) => {
    if (accounts) {
      try {
        await accounts.pool.query('select 1');
      } catch {
        return context.json({ error: 'unavailable', message: 'The database does not answer.' }, 503);
      }
    }
    return context.text('ready');
  });
  server.get('/version', (context) =>
    context.json({ service: 'fieldkit', version: process.env.SERVICE_VERSION ?? 'unknown' }),
  );

  /** The workspace whose proven domain this is, when owners add their own domains. */
  async function portalOf(host: string): Promise<string | null> {
    if (config.customDomains === null || stored === null) {
      return null;
    }
    try {
      return await stored.portalOf(host);
    } catch (error) {
      log.warn('domains unavailable', { error: String(error) });
      return null;
    }
  }

  // Caddy's on-demand TLS asks before it obtains a certificate: only for the portal's own
  // domains and the domains owners have proven. Asked from inside, like health checks.
  server.get('/api/tls/ask', async (context) => {
    const domain = (context.req.query('domain') ?? '').toLowerCase();
    const served = config.publicHosts.includes(domain) || (await portalOf(domain)) !== null;
    return served ? context.body(null, 200) : context.body(null, 404);
  });

  // The portal answers only on its own domains and those owners proved; health checks come
  // from inside, by address.
  server.use(async (context, next) => {
    const { host } = addressOf(context);
    const portal = await portalOf(host);
    if (portal === null && config.publicHosts.length > 0 && !config.publicHosts.includes(host)) {
      return context.html(NOT_FOUND_PAGE, 404);
    }
    context.set('portal', portal);
    await next();
  });

  // Form owners sign in here (DNK-96); people who answer a form never do.
  server.get('/api/accounts', (context) => context.json({ enabled: accounts !== null, oidc: accounts?.oidc ?? null }));
  server.on(
    ['GET', 'POST'],
    '/api/auth/*',
    bodyLimit({ maxSize: 16 * 1024, onError: (context) => context.json({ error: 'too_large' }, 413) }),
    (context) => {
      if (accounts === null) {
        return context.json({ error: 'not_found' }, 404);
      }
      return accounts.handle(
        context.req.raw,
        clientAddress(remote(context), context.req.header('x-forwarded-for'), config.trustedProxies),
      );
    },
  );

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

  // XLSForm (DNK-72): a KoboToolbox or ODK workbook becomes a draft; a form goes out as one.
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  /** A key like the editor draws for a new form. */
  function randomKey(): string {
    return `form-${randomBytes(4).toString('hex').slice(0, 6)}`;
  }

  async function workbook(contract: unknown, key: string): Promise<Response> {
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

  server.get('/embed.js', (context) => {
    context.header('Cache-Control', 'public, max-age=300');
    return context.body(EMBED_SCRIPT, 200, { 'Content-Type': 'text/javascript; charset=utf-8' });
  });

  // The organisation's brand: its name, logo and appearance for the page, and the theme
  // variables it replaces. A form built in a workspace that set its own brand (`?form=<key>`)
  // carries that one. Read on every page load, so a short cache keeps a change quick.
  const css = brandCss(config.brand);
  const installation = { brand: config.brand, logo: config.logo, css };

  // On a workspace's own domain (DNK-99) the whole portal wears the workspace's brand.
  async function brandFor(
    form: string | undefined,
    portal: string | null,
  ): Promise<typeof installation & { query: string }> {
    if (stored === null) {
      return { ...installation, query: '' };
    }
    if (portal !== null) {
      const kept = await stored.brand(portal);
      if (kept === null) {
        return { ...installation, query: '' };
      }
      const brand = readBrand(kept.brand);
      return { brand, logo: kept.logo, css: brandCss(brand), query: '' };
    }
    const kept = form === undefined ? null : await stored.brandOfForm(form);
    if (kept === null || form === undefined) {
      return { ...installation, query: '' };
    }
    const brand = readBrand(kept.brand);
    return { brand, logo: kept.logo, css: brandCss(brand), query: `?form=${encodeURIComponent(form)}` };
  }

  server.get('/api/brand', async (context) => {
    const { brand, logo, query } = await brandFor(context.req.query('form'), context.get('portal'));
    context.header('Cache-Control', 'public, max-age=60');
    return context.json({
      name: brand.name,
      logo: logo === null ? null : `/brand/logo${query}`,
      appearance: brand.appearance,
      headline: config.portal.headline,
      consent: config.portal.consent,
      callback: config.portal.callback,
      freePlan: config.freePlan,
    });
  });
  server.get('/brand.css', async (context) => {
    const { css: theme } = await brandFor(context.req.query('form'), context.get('portal'));
    context.header('Cache-Control', 'public, max-age=60');
    return context.body(theme, 200, { 'Content-Type': 'text/css; charset=utf-8' });
  });
  server.get('/brand/logo', async (context) => {
    const { logo } = await brandFor(context.req.query('form'), context.get('portal'));
    if (logo === null) {
      return context.json({ error: 'not_found' }, 404);
    }
    context.header('Cache-Control', 'public, max-age=60');
    // An SVG logo opened on its own must not run anything on this origin.
    context.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return context.body(new Uint8Array(logo.body), 200, { 'Content-Type': logo.type });
  });

  // A Donka release's self-service form leaves out identifying fields (ADR-009); an agent with the
  // client (the assisted mode) and a form from a file ask everything the contract describes.
  async function contractFor(setting: FormSetting, assisted = false) {
    const { source } = setting;
    if (source.kind === 'file') {
      return { contract: source.contract, form: readContract(source.contract) };
    }
    if (runtime === null) {
      throw new RuntimeUnavailable('no Runtime is configured');
    }
    const contract = await runtime.contract(source);
    const form = readContract(contract);
    return { contract, form: assisted ? form : selfService(form) };
  }

  /** The agent a request comes from, when the assisted mode is on (DNK-93). */
  async function agentOf(context: Context): Promise<Agent | null> {
    const { assisted } = config.modes;
    if (assisted === null || accounts === null) {
      return null;
    }
    return accounts.agent(context.req.raw.headers, assisted.workspace);
  }

  /**
   * Who fills the form, from the request's `mode`: the applicant, when self-service is on, or the
   * agent signed in with the second step. A response refuses anyone else.
   */
  async function fillerOf(context: Context, mode: unknown): Promise<{ agent: Agent | null } | Response> {
    if (mode === 'assisted') {
      const agent = await agentOf(context);
      return agent === null ? context.json({ error: 'agent_required' }, 401) : { agent };
    }
    return config.modes.selfService ? { agent: null } : context.json({ error: 'self_service_off' }, 403);
  }

  // Which modes the page offers, and the agent signed in, if any.
  server.get('/api/modes', async (context) => {
    context.header('Cache-Control', 'no-store');
    return context.json({
      selfService: config.modes.selfService,
      assisted: config.modes.assisted !== null,
      agent: await agentOf(context),
    });
  });

  server.get('/api/forms', async (context) => {
    const listed = [];
    for (const setting of await settings(context.get('portal'))) {
      try {
        const { contract } = await contractFor(setting);
        const hints = isObject(contract['x-donka']) ? contract['x-donka'] : {};
        const form = isObject(hints.form) ? hints.form : {};
        const title = isObject(form.title) ? form.title : { en: setting.key, fr: setting.key };
        listed.push({ key: setting.key, title, catalogue: catalogueOf(contract), closed: setting.closed !== null });
      } catch (error) {
        log.warn('form unavailable', { form: setting.key, error: String(error) });
      }
    }
    return context.json({ forms: listed });
  });

  server.get('/api/forms/:key/contract', async (context) => {
    const setting = await find(context.req.param('key'), context.get('portal'));
    if (!setting) {
      return context.json({ error: 'not_found' }, 404);
    }
    const filler = await fillerOf(context, context.req.query('mode'));
    if (filler instanceof Response) {
      return filler;
    }
    try {
      const { contract } = await contractFor(setting);
      // A Donka release decides, and its self-service page leaves out identifying fields as the
      // server does; an agent asks them.
      const donka = setting.source.kind === 'donka';
      return context.json({
        contract,
        selfService: donka && filler.agent === null,
        decides: donka,
        // The form's own setting, else its owner's in the contract, else the mode's (DNK-101):
        // one question per screen for the public, pages for a branch agent.
        layout: setting.layout ?? layoutOf(contract) ?? (filler.agent === null ? 'questions' : 'pages'),
        closed: setting.closed,
      });
    } catch (error) {
      log.warn('contract unavailable', { form: setting.key, error: String(error) });
      return context.json({ error: 'unavailable' }, 503);
    }
  });

  // Any form served here as an XLSForm, a Donka release's included, for KoboToolbox or ODK.
  server.get('/api/forms/:key/xlsform', async (context) => {
    const setting = await find(context.req.param('key'), context.get('portal'));
    if (!setting) {
      return context.json({ error: 'not_found' }, 404);
    }
    let contract;
    try {
      ({ contract } = await contractFor(setting));
    } catch (error) {
      log.warn('contract unavailable', { form: setting.key, error: String(error) });
      return context.json({ error: 'unavailable' }, 503);
    }
    return workbook(contract, setting.key);
  });

  // The form's direct link as a QR code, on the domain the request names.
  server.get('/api/forms/:key/qr.svg', async (context) => {
    const setting = await find(context.req.param('key'), context.get('portal'));
    if (!setting) {
      return context.json({ error: 'not_found' }, 404);
    }
    const link = `${addressOf(context).origin}/f/${setting.key}`;
    context.header('Cache-Control', 'public, max-age=300');
    return context.body(await qrSvg(link), 200, { 'Content-Type': 'image/svg+xml' });
  });

  server.post(
    '/api/forms/:key/submissions',
    bodyLimit({ maxSize: 16 * 1024, onError: (context) => context.json({ error: 'too_large' }, 413) }),
    async (context) => {
      const setting = await find(context.req.param('key'), context.get('portal'));
      if (!setting) {
        return context.json({ error: 'not_found' }, 404);
      }
      if (setting.closed !== null) {
        return context.json({ error: 'closed' }, 410);
      }
      const wait = budget.take(
        clientAddress(remote(context), context.req.header('x-forwarded-for'), config.trustedProxies),
      );
      if (wait > 0) {
        context.header('Retry-After', String(wait));
        return context.json({ error: 'rate_limited', retryAfter: wait }, 429);
      }
      let body: unknown;
      try {
        body = await context.req.json();
      } catch {
        return context.json({ error: 'invalid' }, 400);
      }
      // A field people never see: only an automated client fills it in.
      if (isObject(body) && typeof body.website === 'string' && body.website !== '') {
        log.info('automated submission refused', { form: setting.key });
        return context.json({ error: 'invalid' }, 400);
      }
      const answers = answersOf(body);
      if (answers === null) {
        return context.json({ error: 'invalid' }, 400);
      }
      const filler = await fillerOf(context, isObject(body) ? body.mode : undefined);
      if (filler instanceof Response) {
        return filler;
      }
      const { agent } = filler;
      // The portal's consent is given with the answers, and kept with them (DNK-93).
      const words = config.portal.consent;
      if (words !== null && !(isObject(body) && body.consent === true)) {
        return context.json({ error: 'consent_required' }, 400);
      }
      const consent: Consent | null = words === null ? null : { at: new Date().toISOString(), text: words };

      let loaded;
      try {
        loaded = await contractFor(setting, agent !== null);
      } catch (error) {
        log.warn('contract unavailable', { form: setting.key, error: String(error) });
        return context.json({ error: 'unavailable' }, 503);
      }
      const known = new Set(loaded.form.fields.map((field) => field.path));
      if (Object.keys(answers).some((path) => !known.has(path))) {
        return context.json({ error: 'invalid' }, 400);
      }
      const problems = check(loaded.form, answers);
      if (problems.length === 0) {
        problems.push(...checkContract(loaded.contract, answers, loaded.form));
      }
      if (problems.length > 0) {
        return context.json({ error: 'invalid_answers', problems }, 422);
      }

      const reference = referenceCode();
      // Answers to questions the other answers no longer ask for (DNK-102) are not sent.
      const request = toRequest(answers, loaded.form);
      const { source } = setting;
      let reply: Json = { reference };
      let outcome: string | null = null;
      if (source.kind === 'donka' && runtime !== null) {
        try {
          const evaluation = await runtime.evaluate(source, request, reference);
          const result = present(presentation(loaded.contract), evaluation.result);
          outcome = result.outcome;
          reply = { reference, ...result };
          // The request reaches Studio with the decision; kept and sent again when Studio is down.
          if (studio !== null && evaluation.releaseId !== null) {
            const receipt = await studio.send({
              releaseId: evaluation.releaseId,
              decisionKey: source.decision.replace(/\.json$/i, ''),
              decisionId: evaluation.decisionId,
              reference,
              mode: agent === null ? 'self_service' : 'assisted',
              answers: request,
              result: evaluation.result,
              consent,
              agent,
              locale: isObject(body) && body.locale === 'fr' ? 'fr' : 'en',
              outcome: result.outcome,
              branch: branchAnswer(loaded.contract, answers),
            });
            // The agent opens the request in Studio; an applicant is never shown Studio.
            if (agent !== null) {
              reply.studio = receipt === null ? { link: null } : { link: receipt.link };
            } else if (config.portal.callback !== null) {
              // The applicant may leave a number for a call back, with its own consent (DNK-80).
              reply.callback = config.portal.callback;
            }
          }
          log.info('submission decided', {
            form: setting.key,
            reference,
            outcome,
            decisionId: evaluation.decisionId,
            consentAt: consent?.at ?? null,
            agent: agent?.email ?? null,
          });
        } catch (error) {
          if (error instanceof RuntimeRefused) {
            log.warn('runtime refused the request', { form: setting.key, reference });
            return context.json({ error: 'invalid_answers', problems: [] }, 422);
          }
          if (error instanceof RuntimeUnavailable || error instanceof ContractError) {
            log.warn('runtime unavailable', { form: setting.key, reference, error: String(error) });
            return context.json({ error: 'unavailable' }, 503);
          }
          throw error;
        }
      } else {
        log.info('submission received', { form: setting.key, reference, consentAt: consent?.at ?? null });
      }
      // A form built in the editor keeps its responses; the respondent hears if that failed.
      if (setting.stored !== undefined && stored !== null) {
        try {
          await stored.record(setting.stored.id, setting.stored.version, reference, request, consent);
        } catch (error) {
          log.warn('response not kept', { form: setting.key, reference, error: String(error) });
          return context.json({ error: 'unavailable' }, 503);
        }
      }
      if (setting.webhook !== null && webhooks !== null) {
        webhooks.send(setting.webhook, {
          form: setting.key,
          reference,
          submittedAt: new Date().toISOString(),
          answers: request,
          outcome,
          consent,
        });
      }
      return context.json(reply);
    },
  );

  // A phone number for a call back, left after the result with its own consent (DNK-80). It goes
  // to Studio with the request's reference and is neither kept nor logged here.
  server.post(
    '/api/forms/:key/submissions/:reference/callback',
    bodyLimit({ maxSize: 1024, onError: (context) => context.json({ error: 'too_large' }, 413) }),
    async (context) => {
      const words = config.portal.callback;
      const setting = await find(context.req.param('key'), context.get('portal'));
      if (words === null || studio === null || !setting || setting.source.kind !== 'donka') {
        return context.json({ error: 'not_found' }, 404);
      }
      const wait = budget.take(
        clientAddress(remote(context), context.req.header('x-forwarded-for'), config.trustedProxies),
      );
      if (wait > 0) {
        context.header('Retry-After', String(wait));
        return context.json({ error: 'rate_limited', retryAfter: wait }, 429);
      }
      let body: unknown;
      try {
        body = await context.req.json();
      } catch {
        return context.json({ error: 'invalid' }, 400);
      }
      if (!isObject(body) || (typeof body.website === 'string' && body.website !== '')) {
        return context.json({ error: 'invalid' }, 400);
      }
      if (body.consent !== true) {
        return context.json({ error: 'consent_required' }, 400);
      }
      const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
      if (!isPhone(phone)) {
        return context.json({ error: 'invalid_phone' }, 400);
      }
      const reference = context.req.param('reference');
      const outcome = await studio.callback({
        reference,
        phone,
        consent: { at: new Date().toISOString(), text: words },
      });
      switch (outcome) {
        case 'kept':
          return context.json({ kept: true });
        case 'invalid':
          return context.json({ error: 'invalid_phone' }, 400);
        case 'not_found':
          return context.json({ error: 'not_found' }, 404);
        case 'taken':
          return context.json({ error: 'taken' }, 409);
        default:
          return context.json({ error: 'unavailable' }, 503);
      }
    },
  );

  if (config.webDir !== null) {
    // A form's own page may be shown in an iframe by the sites listed for it, and only there.
    servePage(server, config.webDir, async (path) => {
      const match = /^\/f\/([a-z0-9-]+)\/?$/.exec(path);
      return match?.[1] === undefined ? [] : ((await find(match[1]))?.embed ?? []);
    });
  }

  server.onError((error, context) => {
    log.warn('unexpected error', { error: String(error) });
    return context.json({ error: 'unavailable' }, 500);
  });

  return server;
}
