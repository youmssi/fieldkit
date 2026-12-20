/**
 * Accounts and workspaces (DNK-96) against a real PostgreSQL: `FIELDKIT_TEST_DATABASE_URL` names
 * an empty database the tests may reset. Without it these tests are skipped.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';

import { contractOf, draftOf, newDraft, newQuestion } from '@donka/fieldkit-core';

import {
  accounts,
  app,
  FIELDKIT_BRAND,
  loadConfig,
  runtime,
  store,
  studio,
  type Accounts,
  type Config,
  type Fetch,
  type Mail,
  type Store,
} from '../src/index.ts';
import { readXlsForm, writeXlsForm } from '../src/xlsx.ts';

const DATABASE = process.env.FIELDKIT_TEST_DATABASE_URL;
const ORIGIN = 'http://forms.test';

const base: Config = {
  runtime: null,
  studio: null,
  modes: { selfService: true, assisted: null },
  freePlan: false,
  catalogues: [],
  forms: [],
  webhookSecret: null,
  webhookDelaysMs: [0],
  brand: FIELDKIT_BRAND,
  logo: null,
  portal: { headline: null, consent: null, callback: null },
  publicHosts: [],
  customDomains: null,
  host: '127.0.0.1',
  port: 8070,
  rateLimit: 20,
  trustedProxies: [],
  contractTtlMs: 60_000,
  runtimeTimeoutMs: 1_000,
  webDir: null,
  accounts: null,
};

const silent = { info: () => undefined, warn: () => undefined };

/** A browser: it keeps its cookies and sends the page's origin, as the page does. */
class Browser {
  cookies = new Map<string, string>();
  readonly server: ReturnType<typeof app>;
  readonly address: string;
  constructor(server: ReturnType<typeof app>, address = '203.0.113.10') {
    this.server = server;
    this.address = address;
  }

  async call(
    path: string,
    body?: unknown,
    language = 'en',
    method = body === undefined ? 'GET' : 'POST',
    origin = ORIGIN,
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const headers: Record<string, string> = { origin, 'accept-language': language };
    if (this.cookies.size > 0) {
      headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    const response = await this.server.request(
      `${ORIGIN}${path}`,
      {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { address: this.address },
    );
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (value === '' || /max-age=0/i.test(line)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    const text = await response.text();
    let json: Record<string, unknown> = {};
    try {
      json = (text === '' ? null : (JSON.parse(text) as Record<string, unknown> | null)) ?? {};
    } catch {
      json = { text };
    }
    return { status: response.status, json };
  }
}

describe('without a database (DNK-96)', () => {
  it('serves forms and offers no sign-in', async () => {
    const server = app({ config: base, runtime: null, webhooks: null, log: silent, remote: () => '127.0.0.1' });
    const status = await server.request('/api/accounts');
    assert.deepEqual(await status.json(), { enabled: false, oidc: null });
    const signIn = await server.request('/api/auth/sign-in/email', { method: 'POST', body: '{}' });
    assert.equal(signIn.status, 404);
  });

  it('asks for everything sign-in needs once a database is set', () => {
    const env = {
      FIELDKIT_FORMS: '[{"catalogue":"credit"}]',
      FIELDKIT_RUNTIME_URL: 'http://runtime.internal',
      FIELDKIT_RUNTIME_TOKEN: 'dnk_rt_secret',
      FIELDKIT_WEB_DIR: 'none',
      FIELDKIT_DATABASE_URL: 'postgres://db/fieldkit',
    };
    assert.throws(() => loadConfig(env), /FIELDKIT_AUTH_SECRET: required/);
    const secret = 'x'.repeat(32);
    assert.throws(() => loadConfig({ ...env, FIELDKIT_AUTH_SECRET: secret }), /FIELDKIT_PUBLIC_URL/);
    const full = {
      ...env,
      FIELDKIT_AUTH_SECRET: secret,
      FIELDKIT_PUBLIC_URL: 'https://forms.example.org/',
      FIELDKIT_SMTP_URL: 'smtp://mail.internal:25',
      FIELDKIT_MAIL_FROM: 'Forms <forms@example.org>',
    };
    assert.deepEqual(loadConfig(full).accounts, {
      databaseUrl: 'postgres://db/fieldkit',
      secret,
      publicUrl: 'https://forms.example.org',
      mail: { url: 'smtp://mail.internal:25', from: 'Forms <forms@example.org>' },
      oidc: null,
    });
    assert.throws(() => loadConfig({ ...full, FIELDKIT_OIDC_ISSUER: 'https://id.example.org' }), /CLIENT_ID/);
    // Who fills a form (DNK-93): the applicant by default; agents need the database and a workspace.
    assert.deepEqual(loadConfig(full).modes, { selfService: true, assisted: null });
    assert.throws(() => loadConfig({ ...full, FIELDKIT_MODES: 'kiosk' }), /FIELDKIT_MODES: self_service, assisted/);
    assert.throws(() => loadConfig({ ...full, FIELDKIT_MODES: 'assisted' }), /FIELDKIT_AGENTS_WORKSPACE/);
    assert.deepEqual(loadConfig({ ...full, FIELDKIT_MODES: 'assisted', FIELDKIT_AGENTS_WORKSPACE: 'agents' }).modes, {
      selfService: false,
      assisted: { workspace: 'agents' },
    });
    assert.deepEqual(
      loadConfig({ ...full, FIELDKIT_MODES: 'self_service, assisted', FIELDKIT_AGENTS_WORKSPACE: 'agents' }).modes,
      { selfService: true, assisted: { workspace: 'agents' } },
    );
    assert.throws(
      () => loadConfig({ ...env, FIELDKIT_DATABASE_URL: undefined, FIELDKIT_MODES: 'assisted' }),
      /assisted needs FIELDKIT_DATABASE_URL/,
    );
    assert.equal(
      loadConfig({
        ...full,
        FIELDKIT_OIDC_ISSUER: 'https://id.example.org/',
        FIELDKIT_OIDC_CLIENT_ID: 'fieldkit',
        FIELDKIT_OIDC_CLIENT_SECRET: 'oidc-secret',
        FIELDKIT_OIDC_NAME: 'Bank sign-in',
      }).accounts?.oidc?.issuer,
      'https://id.example.org',
    );
  });
});

interface Person {
  sub: string;
  email: string;
  name: string;
}

/** The organisation's OpenID Connect provider: it signs in whoever `next` names. */
async function identityProvider() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const state: { next: Person; nonce: string; issuer: string } = {
    next: { sub: '', email: '', name: '' },
    nonce: '',
    issuer: '',
  };
  const server: Server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', state.issuer).pathname;
    const reply = (body: unknown) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (path === '/.well-known/openid-configuration') {
      reply({
        issuer: state.issuer,
        authorization_endpoint: `${state.issuer}/authorize`,
        token_endpoint: `${state.issuer}/token`,
        userinfo_endpoint: `${state.issuer}/userinfo`,
        jwks_uri: `${state.issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
      });
    } else if (path === '/jwks') {
      reply({ keys: [jwk] });
    } else if (path === '/token') {
      const { sub, email, name } = state.next;
      void new SignJWT({ email, name, email_verified: true, nonce: state.nonce })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(state.issuer)
        .setAudience('fieldkit')
        .setSubject(sub)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey)
        .then((idToken) => {
          reply({ access_token: `at-${sub}`, token_type: 'Bearer', expires_in: 300, id_token: idToken });
        });
    } else if (path === '/userinfo') {
      reply({ ...state.next, email_verified: true });
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { state, close: () => new Promise((resolve) => server.close(resolve)) };
}

/** The code an authenticator app shows now for an `otpauth://` link (RFC 6238, SHA-1, 6 digits). */
function totp(uri: string, at = Date.now()): string {
  const encoded = new URL(uri).searchParams.get('secret') ?? '';
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const letter of encoded.replace(/=+$/, '').toUpperCase()) {
    bits += alphabet.indexOf(letter).toString(2).padStart(5, '0');
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = (digest.at(-1) ?? 0) & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

describe('accounts and workspaces (DNK-96)', { skip: DATABASE === undefined }, () => {
  const mails: Mail[] = [];
  let signIn: Accounts;
  let server: ReturnType<typeof app>;
  let forms: Store;
  let provider: Awaited<ReturnType<typeof identityProvider>>;
  let accountSettings: NonNullable<Config['accounts']>;

  before(async () => {
    provider = await identityProvider();
    const admin = new pg.Client({ connectionString: DATABASE });
    await admin.connect();
    await admin.query('drop schema public cascade; create schema public;');
    await admin.end();
    const settings = {
      databaseUrl: DATABASE ?? '',
      secret: 'a-test-secret-that-is-long-enough-1234',
      publicUrl: ORIGIN,
      mail: { url: 'smtp://unused', from: 'forms@forms.test' },
      oidc: { issuer: provider.state.issuer, clientId: 'fieldkit', clientSecret: 'x', name: 'Bank sign-in' },
    };
    accountSettings = settings;
    signIn = await accounts(settings, { send: (mail) => Promise.resolve(void mails.push(mail)) }, silent);
    const contact = newDraft({ en: 'Contact', fr: 'Contact' });
    contact.pages[0]?.questions.push({ ...newQuestion('email', new Set()), label: { en: 'Email', fr: 'E-mail' } });
    const fixed = {
      key: 'contact',
      source: { kind: 'file' as const, path: 'contact.json', contract: contractOf(contact) },
      webhook: null,
      layout: 'questions' as const,
      closed: null,
      embed: [],
    };
    server = app({
      config: { ...base, accounts: settings, forms: [fixed] },
      stored: (forms = await store(signIn.pool)),
      runtime: null,
      webhooks: null,
      log: silent,
      remote: (context) => (context.env as { address?: string } | undefined)?.address,
      accounts: signIn,
    });
  });

  after(async () => {
    await signIn.close();
    await provider.close();
  });

  const lastMail = (to: string) => [...mails].reverse().find((mail) => mail.to === to);
  const linkIn = (mail: Mail | undefined) => /https?:\/\/\S+/.exec(mail?.text ?? '')?.[0] ?? '';

  it('says sign-in is offered, and by which provider', async () => {
    const status = await server.request('/api/accounts');
    assert.deepEqual(await status.json(), { enabled: true, oidc: 'Bank sign-in' });
  });

  it('signs up, out and in, with the password kept as an Argon2id hash', async () => {
    const amina = new Browser(server);
    const up = await amina.call('/api/auth/sign-up/email', {
      name: 'Amina Diallo',
      email: 'amina@bank.example',
      password: 'a long enough password',
    });
    assert.equal(up.status, 200);
    assert.notEqual((await amina.call('/api/auth/get-session')).json.user, undefined);

    const stored = await signIn.pool.query<{ password: string }>(
      `select a.password from account a join "user" u on u.id = a."userId" where u.email = $1`,
      ['amina@bank.example'],
    );
    assert.match(stored.rows[0]?.password ?? '', /^\$argon2id\$/);

    assert.equal((await amina.call('/api/auth/sign-out', {})).status, 200);
    assert.equal((await amina.call('/api/auth/get-session')).json.user, undefined);

    const short = await new Browser(server, '203.0.113.11').call('/api/auth/sign-up/email', {
      name: 'Short',
      email: 'short@bank.example',
      password: 'too short',
    });
    assert.equal(short.status, 400);

    const wrong = await amina.call('/api/auth/sign-in/email', {
      email: 'amina@bank.example',
      password: 'not it at all',
    });
    assert.equal(wrong.status, 401);
    const right = await amina.call('/api/auth/sign-in/email', {
      email: 'amina@bank.example',
      password: 'a long enough password',
    });
    assert.equal(right.status, 200);
  });

  it('limits sign-in attempts from one address', async () => {
    const guesser = new Browser(server, '198.51.100.7');
    const statuses = [];
    for (let attempt = 0; attempt < 7; attempt += 1) {
      statuses.push(
        (await guesser.call('/api/auth/sign-in/email', { email: 'amina@bank.example', password: `guess ${attempt}!!` }))
          .status,
      );
    }
    assert.deepEqual(statuses.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.equal(statuses[6], 429);
  });

  it('resets a password by email, in the reader’s language, and ends the old sessions', async () => {
    const before = new Browser(server, '203.0.113.20');
    await before.call('/api/auth/sign-in/email', { email: 'amina@bank.example', password: 'a long enough password' });

    const asker = new Browser(server, '203.0.113.21');
    const asked = await asker.call(
      '/api/auth/request-password-reset',
      { email: 'amina@bank.example', redirectTo: `${ORIGIN}/account/reset` },
      'fr',
    );
    assert.equal(asked.status, 200);
    const mail = lastMail('amina@bank.example');
    assert.match(mail?.subject ?? '', /Réinitialisez/);
    const token = /reset-password\/([^?\s]+)/.exec(linkIn(mail))?.[1] ?? '';
    assert.notEqual(token, '');

    const reset = await asker.call('/api/auth/reset-password', { token, newPassword: 'a brand new long password' });
    assert.equal(reset.status, 200);
    assert.equal((await before.call('/api/auth/get-session')).json.user, undefined);
    const again = await asker.call('/api/auth/sign-in/email', {
      email: 'amina@bank.example',
      password: 'a brand new long password',
    });
    assert.equal(again.status, 200);

    // An unknown address gets the same answer, and no email.
    const count = mails.length;
    const unknown = await asker.call('/api/auth/request-password-reset', {
      email: 'nobody@bank.example',
      redirectTo: `${ORIGIN}/account/reset`,
    });
    assert.equal(unknown.status, 200);
    assert.equal(mails.length, count);
  });

  it('lets an owner invite an editor, change roles and remove members, and audits each change', async () => {
    const owner = new Browser(server, '203.0.113.30');
    await owner.call('/api/auth/sign-in/email', { email: 'amina@bank.example', password: 'a brand new long password' });
    const created = await owner.call('/api/auth/organization/create', { name: 'Crédit', slug: 'credit-1' });
    assert.equal(created.status, 200);
    const workspace = String(created.json.id);

    const invited = await owner.call('/api/auth/organization/invite-member', {
      email: 'kofi@bank.example',
      role: 'editor',
      organizationId: workspace,
    });
    assert.equal(invited.status, 200);
    const link = linkIn(lastMail('kofi@bank.example'));
    const invitation = /\/account\/invitation\/(\S+)$/.exec(link)?.[1] ?? '';
    assert.notEqual(invitation, '');

    const editor = new Browser(server, '203.0.113.31');
    await editor.call('/api/auth/sign-up/email', {
      name: 'Kofi Mensah',
      email: 'kofi@bank.example',
      password: 'kofi has a long password',
    });
    const accepted = await editor.call('/api/auth/organization/accept-invitation', { invitationId: invitation });
    assert.equal(accepted.status, 200);

    // An editor cannot invite.
    const refused = await editor.call('/api/auth/organization/invite-member', {
      email: 'someone@bank.example',
      role: 'editor',
      organizationId: workspace,
    });
    assert.equal(refused.status, 403);

    const members = await owner.call(`/api/auth/organization/get-full-organization?organizationId=${workspace}`);
    const kofi = (members.json.members as { id: string; role: string; user: { email: string } }[]).find(
      (member) => member.user.email === 'kofi@bank.example',
    );
    assert.ok(kofi);
    assert.equal(kofi.role, 'editor');
    const promoted = await owner.call('/api/auth/organization/update-member-role', {
      memberId: kofi.id,
      role: 'owner',
      organizationId: workspace,
    });
    assert.equal(promoted.status, 200);
    const removed = await owner.call('/api/auth/organization/remove-member', {
      memberIdOrEmail: kofi.id,
      organizationId: workspace,
    });
    assert.equal(removed.status, 200);

    const audit = await signIn.pool.query<{ action: string; actor: string | null; workspace: string | null }>(
      'select action, actor, workspace from fieldkit_audit order by id',
    );
    assert.deepEqual(
      audit.rows.map((row) => row.action),
      [
        'workspace.create',
        'workspace.invite-member',
        'workspace.accept-invitation',
        'workspace.update-member-role',
        'workspace.remove-member',
      ],
    );
    assert.ok(audit.rows.every((row) => row.actor !== null && row.workspace === workspace));
  });

  it('signs in through the organisation’s provider, matched by subject', async () => {
    async function through(browser: Browser, person: Person) {
      const started = await browser.call('/api/auth/sign-in/social', { provider: 'oidc', callbackURL: '/account' });
      const authorize = new URL(String(started.json.url));
      provider.state.next = person;
      provider.state.nonce = authorize.searchParams.get('nonce') ?? '';
      const state = authorize.searchParams.get('state') ?? '';
      const back = await browser.call(`/api/auth/callback/oidc?code=c-${person.sub}&state=${state}`);
      return { back, session: await browser.call('/api/auth/get-session') };
    }
    const fatou = { sub: 'staff-1042', email: 'fatou@bank.example', name: 'Fatou Camara' };
    const first = await through(new Browser(server, '203.0.113.40'), fatou);
    const user = first.session.json.user as { id: string; email: string } | undefined;
    assert.ok(user);
    assert.equal(user.email, 'fatou@bank.example');

    // The provider changed her email: the subject still finds the same account.
    const second = await through(new Browser(server, '203.0.113.41'), { ...fatou, email: 'f.camara@bank.example' });
    assert.equal((second.session.json.user as { id: string } | undefined)?.id, user.id);

    // Another subject claiming a password account's email does not take it over.
    const intruder = await through(new Browser(server, '203.0.113.42'), {
      sub: 'staff-9999',
      email: 'amina@bank.example',
      name: 'Not Amina',
    });
    assert.equal(intruder.session.json.user, undefined);
  });
  it('lets workspace members build, publish and delete a form, served only once published (DNK-97)', async () => {
    const owner = new Browser(server, '203.0.113.50');
    await owner.call('/api/auth/sign-in/email', { email: 'amina@bank.example', password: 'a brand new long password' });
    const workspace = String(
      (await owner.call('/api/auth/organization/create', { name: 'Forms', slug: 'forms-1' })).json.id,
    );
    const forms = `/api/workspaces/${workspace}/forms`;

    // Neither a stranger, nor someone signed out, nor another site may touch the workspace's forms.
    const stranger = new Browser(server, '203.0.113.51');
    await stranger.call('/api/auth/sign-in/email', {
      email: 'kofi@bank.example',
      password: 'kofi has a long password',
    });
    assert.equal((await stranger.call(forms)).status, 403);
    assert.equal((await new Browser(server).call(forms)).status, 401);
    const draft = newDraft({ en: 'Contact us', fr: 'Contactez-nous' });
    const elsewhere = await owner.call(
      forms,
      { key: 'hello', contract: contractOf(draft) },
      'en',
      'POST',
      'https://evil.example',
    );
    assert.equal(elsewhere.status, 403);

    // A key the server's settings use stays theirs; a contract the editor cannot open is refused.
    assert.equal((await owner.call(forms, { key: 'contact', contract: contractOf(draft) })).status, 409);
    assert.equal((await owner.call(forms, { key: 'Bad Key', contract: contractOf(draft) })).status, 422);
    const nested = { type: 'object', properties: { a: { type: 'object', properties: { b: { type: 'string' } } } } };
    assert.equal((await owner.call(forms, { key: 'nested', contract: nested })).status, 422);

    const created = await owner.call(forms, { key: 'hello', contract: contractOf(draft) });
    assert.equal(created.status, 201);
    const id = String(created.json.id);
    assert.equal(created.json.version, null);
    assert.equal((await owner.call(forms, { key: 'hello', contract: contractOf(draft) })).status, 409);

    // A form without a question cannot be published.
    const empty = await owner.call(`${forms}/${id}/publish`, {});
    assert.equal(empty.status, 422);
    assert.deepEqual(empty.json.problems, [{ key: '', problem: 'no-questions' }]);

    const question = { ...newQuestion('multiple', new Set()), label: { en: 'Topics', fr: 'Sujets' }, required: true };
    draft.pages[0]?.questions.push(question);
    const saved = await owner.call(`${forms}/${id}`, { contract: contractOf(draft) }, 'en', 'PUT');
    assert.equal(saved.status, 200);
    assert.equal((await server.request('/api/forms/hello/contract')).status, 404);

    const published = await owner.call(`${forms}/${id}/publish`, {});
    assert.equal(published.status, 200);
    assert.equal(published.json.version, 1);
    const listed = (await (await server.request('/api/forms')).json()) as { forms: { key: string }[] };
    assert.deepEqual(
      listed.forms.map((form) => form.key),
      ['contact', 'hello'],
    );

    // A respondent answers the published version with several choices.
    const answer = (answers: unknown) =>
      server.request(
        '/api/forms/hello/submissions',
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers }) },
        { address: '203.0.113.52' },
      );
    assert.equal((await answer({ [question.key]: ['option_1', 'option_2'] })).status, 200);
    assert.equal((await answer({ [question.key]: ['option_9'] })).status, 422);
    assert.equal((await answer({ [question.key]: [] })).status, 422);

    // Changes stay in the draft until the next version.
    const changed = await owner.call(
      `${forms}/${id}`,
      { contract: contractOf({ ...draft, title: { en: 'New', fr: 'Nouveau' } }) },
      'en',
      'PUT',
    );
    assert.deepEqual(changed.json.title, { en: 'New', fr: 'Nouveau' });
    const served = (await (await server.request('/api/forms/hello/contract')).json()) as {
      contract: { 'x-donka': { form: { title: unknown } } };
    };
    assert.deepEqual(served.contract['x-donka'].form.title, { en: 'Contact us', fr: 'Contactez-nous' });

    assert.equal((await owner.call(`${forms}/${id}`, undefined, 'en', 'DELETE')).status, 204);
    assert.equal((await server.request('/api/forms/hello/contract')).status, 404);

    const audit = await signIn.pool.query<{ action: string; actor: string | null }>(
      `select action, actor from fieldkit_audit where workspace = $1 and action like 'form.%' order by id`,
      [workspace],
    );
    assert.deepEqual(
      audit.rows.map((row) => row.action),
      ['form.create', 'form.save', 'form.publish', 'form.save', 'form.delete'],
    );
    assert.ok(audit.rows.every((row) => row.actor !== null));
  });
  it('keeps an editor form’s responses: listed, filtered, opened, deleted, exported, and purged (DNK-98)', async () => {
    const owner = new Browser(server, '203.0.113.60');
    await owner.call('/api/auth/sign-in/email', { email: 'amina@bank.example', password: 'a brand new long password' });
    const workspace = String(
      (await owner.call('/api/auth/organization/create', { name: 'Answers', slug: 'answers-1' })).json.id,
    );
    const forms_ = `/api/workspaces/${workspace}/forms`;
    const draft = newDraft({ en: 'Feedback', fr: 'Avis' });
    const comment = { ...newQuestion('short', new Set()), label: { en: 'Comment', fr: 'Commentaire' } };
    const topics = { ...newQuestion('multiple', new Set(['short'])), label: { en: 'Topics', fr: 'Sujets' } };
    // Asked in this order, which the export follows.
    draft.pages[0]?.questions.push(topics, comment);
    const id = String((await owner.call(forms_, { key: 'feedback', contract: contractOf(draft) })).json.id);
    assert.equal((await owner.call(`${forms_}/${id}/publish`, {})).status, 200);
    assert.equal(
      (await owner.call(`${forms_}/${id}`, { contract: contractOf(draft), retentionDays: 10 }, 'en', 'PUT')).status,
      422,
    );
    const kept = await owner.call(`${forms_}/${id}`, { contract: contractOf(draft), retentionDays: 30 }, 'en', 'PUT');
    assert.equal(kept.json.retentionDays, 30);

    const references: string[] = [];
    for (const answers of [
      { [comment.key]: '=HYPERLINK("http://evil.example")', [topics.key]: ['option_1', 'option_2'] },
      { [comment.key]: 'Très "bien"' },
      { [topics.key]: ['option_2'] },
    ]) {
      const sent = await server.request(
        '/api/forms/feedback/submissions',
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers }) },
        { address: '203.0.113.61' },
      );
      references.push(((await sent.json()) as { reference: string }).reference);
    }

    // Only members read them.
    assert.equal((await new Browser(server).call(`${forms_}/${id}/responses`)).status, 401);
    const listed = await owner.call(`${forms_}/${id}/responses`);
    assert.equal(listed.json.total, 3);
    const rows = listed.json.responses as { id: string; reference: string; version: number; answers: object }[];
    assert.deepEqual(
      rows.map((row) => row.reference),
      [...references].reverse(),
    );
    assert.ok(rows.every((row) => row.version === 1));
    assert.notEqual(listed.json.contract, null);

    const one = references[1] ?? '';
    const searched = await owner.call(`${forms_}/${id}/responses?reference=${one.slice(-4).toLowerCase()}`);
    assert.deepEqual(
      (searched.json.responses as { reference: string }[]).map((row) => row.reference),
      [one],
    );
    const today = new Date().toISOString().slice(0, 10);
    assert.equal((await owner.call(`${forms_}/${id}/responses?from=${today}&to=${today}`)).json.total, 3);
    assert.equal((await owner.call(`${forms_}/${id}/responses?to=2000-01-01`)).json.total, 0);
    assert.equal((await owner.call(`${forms_}/${id}/responses?from=yesterday`)).status, 400);

    const opened = await owner.call(`${forms_}/${id}/responses/${rows[1]?.id ?? ''}`);
    assert.deepEqual(opened.json.answers, { [comment.key]: 'Très "bien"' });
    // This portal asks no consent, so none is recorded.
    assert.equal(opened.json.consent, null);

    // The export: UTF-8 with a mark, a header, formulas neutralised, quotes doubled.
    const exported = await server.request(`${ORIGIN}${forms_}/${id}/responses.csv`, {
      headers: { cookie: [...owner.cookies].map(([name, value]) => `${name}=${value}`).join('; ') },
    });
    assert.equal(exported.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.match(
      exported.headers.get('content-disposition') ?? '',
      /attachment; filename="feedback-\d{4}-\d{2}-\d{2}\.csv"/,
    );
    const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await exported.arrayBuffer());
    assert.ok(csv.startsWith('\uFEFF"reference","received_at","version","multiple","short"\r\n'));
    assert.ok(csv.includes(`"option_1; option_2","'=HYPERLINK(""http://evil.example"")"`));
    assert.ok(csv.includes('"","Très ""bien"""'));
    assert.equal(csv.trimEnd().split('\r\n').length, 4);

    assert.equal(
      (await owner.call(`${forms_}/${id}/responses/${rows[0]?.id ?? ''}`, undefined, 'en', 'DELETE')).status,
      204,
    );
    assert.equal((await owner.call(`${forms_}/${id}/responses`)).json.total, 2);

    // Older than the form keeps them: deleted.
    await signIn.pool.query(
      `update fieldkit_responses set received_at = now() - interval '31 days' where reference = $1`,
      [references[0] === rows[0]?.reference ? references[1] : references[0]],
    );
    assert.equal(await forms.purge(), 1);
    assert.equal((await owner.call(`${forms_}/${id}/responses`)).json.total, 1);

    const audit = await signIn.pool.query<{ action: string; actor: string | null }>(
      `select action, actor from fieldkit_audit where workspace = $1 and action like 'form.respon%' order by id`,
      [workspace],
    );
    assert.deepEqual([...new Set(audit.rows.map((row) => row.action))].sort(), [
      'form.response.delete',
      'form.response.read',
      'form.responses.export',
      'form.responses.list',
    ]);
    assert.ok(audit.rows.every((row) => row.actor !== null));
  });

  it('lets a workspace owner set its brand after a preview, which its forms then carry (DNK-100)', async () => {
    const owner = new Browser(server, '203.0.113.80');
    await owner.call('/api/auth/sign-in/email', { email: 'amina@bank.example', password: 'a brand new long password' });
    const workspace = String(
      (await owner.call('/api/auth/organization/create', { name: 'Coopérative', slug: 'coop-1' })).json.id,
    );
    const brand_ = `/api/workspaces/${workspace}/brand`;
    const draft = newDraft({ en: 'Join', fr: 'Adhérer' });
    draft.pages[0]?.questions.push({ ...newQuestion('short', new Set()), label: { en: 'Name', fr: 'Nom' } });
    const id = String(
      (await owner.call(`/api/workspaces/${workspace}/forms`, { key: 'adherer', contract: contractOf(draft) })).json.id,
    );
    assert.equal((await owner.call(`/api/workspaces/${workspace}/forms/${id}/publish`, {})).status, 200);

    // Until then the workspace and its forms use the installation's brand.
    assert.deepEqual((await owner.call(brand_)).json, { brand: null, logo: null, owner: true });
    assert.equal(await (await server.request('/brand.css?form=adherer')).text(), '');

    // A preview shows a change inside the owner's page only, and names an unreadable colour.
    const brand = { name: 'Coop Verte', primary: '#1b5e20', font: 'inter', radius: 0.5, appearance: 'light' };
    const preview = await owner.call(`${brand_}/preview`, { brand });
    assert.match(String(preview.json.css), /html \[data-brand-preview\] \{[^}]*--primary: #1b5e20;/);
    assert.match(String(preview.json.css), /html \.dark\[data-brand-preview\] \{/);
    const pale = await owner.call(`${brand_}/preview`, { brand: { ...brand, primary: '#ffff00' } });
    assert.equal(pale.status, 422);
    assert.match(String(pale.json.reason), /^primary: /);

    // An editor sees and previews it; only an owner saves it.
    const editor = new Browser(server, '203.0.113.81');
    await editor.call('/api/auth/sign-in/email', { email: 'kofi@bank.example', password: 'kofi has a long password' });
    const kofi = await signIn.pool.query<{ id: string }>(`select id from "user" where email = 'kofi@bank.example'`);
    await signIn.pool.query(
      `insert into member (id, "organizationId", "userId", role, "createdAt") values ('coop-editor', $1, $2, 'editor', now())`,
      [workspace, kofi.rows[0]?.id],
    );
    assert.equal((await editor.call(brand_)).json.owner, false);
    assert.equal((await editor.call(`${brand_}/preview`, { brand })).status, 200);
    assert.equal((await editor.call(brand_, { brand }, 'en', 'PUT')).status, 403);
    assert.equal((await editor.call(brand_, undefined, 'en', 'DELETE')).status, 403);

    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`;
    assert.equal((await owner.call(brand_, { brand, logo: 'data:text/html;base64,PGI+' }, 'en', 'PUT')).status, 422);
    const saved = await owner.call(brand_, { brand, logo: svg }, 'en', 'PUT');
    assert.equal(saved.status, 200);
    assert.deepEqual((await owner.call(brand_)).json.logo, svg);

    // The form's page carries it; the rest of the portal keeps the installation's.
    assert.deepEqual(await (await server.request('/api/brand?form=adherer')).json(), {
      name: { en: 'Coop Verte', fr: 'Coop Verte' },
      logo: '/brand/logo?form=adherer',
      appearance: 'light',
      headline: null,
      consent: null,
      callback: null,
      freePlan: false,
    });
    assert.match(
      await (await server.request('/brand.css?form=adherer')).text(),
      /html:root \{[^}]*--primary: #1b5e20;/,
    );
    const logo = await server.request('/brand/logo?form=adherer');
    assert.equal(logo.headers.get('content-type'), 'image/svg+xml');
    assert.match(logo.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.equal(await (await server.request('/brand.css')).text(), '');
    assert.equal(((await (await server.request('/api/brand')).json()) as { logo: unknown }).logo, null);

    // Saving without a logo keeps it; going back to the installation's brand removes both.
    assert.equal((await owner.call(brand_, { brand: { ...brand, radius: 1 } }, 'en', 'PUT')).status, 200);
    assert.deepEqual((await owner.call(brand_)).json.logo, svg);
    assert.equal((await owner.call(brand_, undefined, 'en', 'DELETE')).status, 204);
    assert.equal((await server.request('/brand/logo?form=adherer')).status, 404);

    const audit = await signIn.pool.query<{ action: string }>(
      `select action from fieldkit_audit where workspace = $1 and action like 'workspace.brand%' order by id`,
      [workspace],
    );
    assert.deepEqual(
      audit.rows.map((row) => row.action),
      ['workspace.brand', 'workspace.brand', 'workspace.brand.remove'],
    );
  });

  it('lets a workspace owner prove a domain of their own, which then shows only its forms (DNK-99)', async () => {
    const records = new Map<string, string[][]>();
    const hosted = app({
      config: { ...base, accounts: accountSettings, customDomains: { target: 'portals.fieldkit.example' } },
      stored: forms,
      runtime: null,
      webhooks: null,
      log: silent,
      remote: (context) => (context.env as { address?: string } | undefined)?.address,
      accounts: signIn,
      resolveTxt: (name) => {
        const found = records.get(name);
        return found === undefined ? Promise.reject(new Error('ENOTFOUND')) : Promise.resolve(found);
      },
    });
    const owner = new Browser(hosted, '203.0.113.90');
    await owner.call('/api/auth/sign-in/email', { email: 'amina@bank.example', password: 'a brand new long password' });
    const workspace = String(
      (await owner.call('/api/auth/organization/create', { name: 'Portail', slug: 'portail-1' })).json.id,
    );
    const other = String(
      (await owner.call('/api/auth/organization/create', { name: 'Autre', slug: 'autre-1' })).json.id,
    );
    const draft = newDraft({ en: 'Request', fr: 'Demande' });
    draft.pages[0]?.questions.push({ ...newQuestion('short', new Set()), label: { en: 'Name', fr: 'Nom' } });
    const id = String(
      (await owner.call(`/api/workspaces/${workspace}/forms`, { key: 'demande', contract: contractOf(draft) })).json.id,
    );
    assert.equal((await owner.call(`/api/workspaces/${workspace}/forms/${id}/publish`, {})).status, 200);
    const domains = `/api/workspaces/${workspace}/domains`;

    // Without hosted domains, owners add none.
    assert.equal((await new Browser(hosted, '203.0.113.93').call(domains)).status, 401);
    const plain = new Browser(server, '203.0.113.91');
    plain.cookies = owner.cookies;
    assert.equal((await plain.call(domains)).status, 404);

    // An owner adds a domain: it is named, refused when it is not theirs to add, and must be proven.
    assert.equal((await owner.call(domains, { domain: 'localhost' })).status, 400);
    assert.equal((await owner.call(domains, { domain: 'portals.fieldkit.example' })).status, 400);
    const added = await owner.call(domains, { domain: 'Formulaires.Coop.Example.' });
    assert.equal(added.status, 201);
    assert.equal(added.json.domain, 'formulaires.coop.example');
    assert.equal(added.json.verified, false);
    const proof = added.json.proof as { name: string; value: string };
    assert.equal(proof.name, '_fieldkit.formulaires.coop.example');
    assert.match(proof.value, /^fieldkit-verify=[0-9a-f]{32}$/);
    assert.equal(
      (await owner.call(`/api/workspaces/${other}/domains`, { domain: 'formulaires.coop.example' })).status,
      409,
    );
    assert.deepEqual((await owner.call(domains)).json, {
      target: 'portals.fieldkit.example',
      domains: [{ domain: 'formulaires.coop.example', verified: false, proof }],
    });

    // No certificate and no portal of its own until the TXT record proves it.
    const ask = (domain: string) => hosted.request(`http://fieldkit:8070/api/tls/ask?domain=${domain}`);
    assert.equal((await ask('formulaires.coop.example')).status, 404);
    const verify = `${domains}/formulaires.coop.example/verify`;
    assert.equal((await owner.call(verify, {})).status, 422);
    records.set(proof.name, [['fieldkit-verify=wrong']]);
    assert.equal((await owner.call(verify, {})).status, 422);
    records.set(proof.name, [['v=spf1 -all'], [proof.value.slice(0, 20), proof.value.slice(20)]]);
    const verified = await owner.call(verify, {});
    assert.equal(verified.status, 200);
    assert.equal(verified.json.verified, true);
    assert.equal((await ask('formulaires.coop.example')).status, 200);
    assert.equal((await ask('elsewhere.example')).status, 404);

    // On its domain, the portal lists only the workspace's forms.
    const listed = await hosted.request('http://formulaires.coop.example/api/forms');
    assert.deepEqual(
      ((await listed.json()) as { forms: { key: string }[] }).forms.map((form) => form.key),
      ['demande'],
    );
    assert.equal((await hosted.request('http://formulaires.coop.example/api/forms/contact/contract')).status, 404);
    assert.equal((await hosted.request('http://formulaires.coop.example/api/forms/demande/contract')).status, 200);
    // The whole portal on that domain wears the workspace's brand.
    const brand = { name: 'Coop Portail', primary: '#1b5e20' };
    assert.equal((await owner.call(`/api/workspaces/${workspace}/brand`, { brand }, 'en', 'PUT')).status, 200);
    assert.match(
      await (await hosted.request('http://formulaires.coop.example/brand.css')).text(),
      /--primary: #1b5e20;/,
    );
    assert.deepEqual(
      ((await (await hosted.request('http://formulaires.coop.example/api/brand')).json()) as { name: unknown }).name,
      { en: 'Coop Portail', fr: 'Coop Portail' },
    );
    assert.equal(await (await hosted.request(`${ORIGIN}/brand.css`)).text(), '');

    // An editor of the workspace does not manage its domains.
    const editor = new Browser(hosted, '203.0.113.92');
    await editor.call('/api/auth/sign-in/email', { email: 'kofi@bank.example', password: 'kofi has a long password' });
    const kofi = await signIn.pool.query<{ id: string }>(`select id from "user" where email = 'kofi@bank.example'`);
    await signIn.pool.query(
      `insert into member (id, "organizationId", "userId", role, "createdAt") values ('portail-editor', $1, $2, 'editor', now())`,
      [workspace, kofi.rows[0]?.id],
    );
    assert.equal((await editor.call(domains)).status, 403);

    assert.equal((await owner.call(`${domains}/formulaires.coop.example`, undefined, 'en', 'DELETE')).status, 204);
    assert.equal((await ask('formulaires.coop.example')).status, 404);
    const audit = await signIn.pool.query<{ action: string }>(
      `select action from fieldkit_audit where workspace = $1 and action like 'workspace.domain%' order by id`,
      [workspace],
    );
    assert.deepEqual(
      audit.rows.map((row) => row.action),
      ['workspace.domain.add', 'workspace.domain.verify', 'workspace.domain.remove'],
    );
  });

  it('lets a member of the agents’ workspace, signed in with the second step, fill a form with a client (DNK-93)', async () => {
    const assessed = {
      type: 'object',
      'x-donka': {
        form: {
          title: { en: 'Salary loan', fr: 'Prêt' },
          result: { field: 'outcome', values: { approve: { outcome: 'favourable' } } },
        },
      },
      required: ['income'],
      properties: {
        income: { type: 'number', title: 'Income' },
        nationalId: { type: 'string', title: 'National ID', 'x-donka': { identifier: true } },
      },
    };
    const rules = {
      paths: {
        '/evaluate/salary.json': {
          post: {
            'x-gorules': { hasInputSchema: true },
            requestBody: { content: { 'application/json': { schema: { properties: { context: assessed } } } } },
          },
        },
      },
    };
    const toStudio: Record<string, unknown>[] = [];
    const fetcher: Fetch = (input, init) => Promise.resolve(answer(input, init));
    const answer = (input: Parameters<Fetch>[0], init: Parameters<Fetch>[1]) => {
      const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
      if (url.endsWith('/api/rules/credit')) {
        return Response.json(rules);
      }
      if (url.includes('/evaluate/')) {
        return Response.json(
          { details: { releaseId: 'rel-1' }, result: { outcome: 'approve' } },
          { headers: { 'x-decision-id': 'd-9' } },
        );
      }
      toStudio.push(JSON.parse(typeof init?.body === 'string' ? init.body : 'null') as Record<string, unknown>);
      return Response.json({ id: 'q-9', link: 'https://studio.bank.example/en/projects/request/?p=credit&r=q-9' });
    };
    const branch = app({
      config: {
        ...base,
        accounts: accountSettings,
        runtime: { url: 'http://runtime.internal', token: 'dnk_rt_x' },
        studio: { url: 'http://studio.internal', token: 'dnk_log_x' },
        forms: [
          {
            key: 'salary',
            source: { kind: 'donka', project: 'credit', decision: 'salary.json' },
            webhook: null,
            layout: null,
            closed: null,
            embed: [],
          },
        ],
        modes: { selfService: false, assisted: { workspace: 'agents-1' } },
      },
      stored: forms,
      runtime: runtime(
        { url: 'http://runtime.internal', token: 'dnk_rt_x', contractTtlMs: 0, timeoutMs: 1_000 },
        fetcher,
      ),
      webhooks: null,
      studio: studio(
        { url: 'http://studio.internal', token: 'dnk_log_x', delaysMs: [], timeoutMs: 1_000 },
        silent,
        fetcher,
      ),
      log: silent,
      remote: (context) => (context.env as { address?: string } | undefined)?.address,
      accounts: signIn,
    });

    // Self-service is off on the internal network: an anonymous visitor gets no form.
    const visitor = new Browser(branch, '203.0.113.120');
    assert.deepEqual((await visitor.call('/api/modes')).json, { selfService: false, assisted: true, agent: null });
    assert.equal((await visitor.call('/api/forms/salary/contract')).status, 403);
    const anonymous = await visitor.call('/api/forms/salary/submissions', { answers: { income: 1 } });
    assert.equal(anonymous.status, 403);
    assert.equal(anonymous.json.error, 'self_service_off');
    assert.equal(anonymous.json.code, 'SELF_SERVICE_OFF');

    const awa = new Browser(branch, '203.0.113.121');
    await awa.call('/api/auth/sign-up/email', {
      name: 'Awa Branch',
      email: 'awa@bank.example',
      password: 'a long enough password',
    });
    assert.equal((await awa.call('/api/auth/organization/create', { name: 'Agents', slug: 'agents-1' })).status, 200);
    // A member without the second step is not an agent yet.
    assert.equal((await awa.call('/api/modes')).json.agent, null);
    const refused = await awa.call('/api/forms/salary/submissions', { mode: 'assisted', answers: { income: 1 } });
    assert.equal(refused.status, 401);
    assert.equal(refused.json.error, 'agent_required');

    // She turns the second step on with her authenticator app, then signs in again with it.
    const enabled = await awa.call('/api/auth/two-factor/enable', { password: 'a long enough password' });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.json));
    const uri = String(enabled.json.totpURI);
    assert.equal((await awa.call('/api/auth/two-factor/verify-totp', { code: totp(uri) })).status, 200);
    await awa.call('/api/auth/sign-out', {});
    const first = await awa.call('/api/auth/sign-in/email', {
      email: 'awa@bank.example',
      password: 'a long enough password',
    });
    assert.equal(first.json.twoFactorRedirect, true);
    assert.equal((await awa.call('/api/modes')).json.agent, null, 'no session before the second step');
    assert.equal((await awa.call('/api/auth/two-factor/verify-totp', { code: totp(uri) })).status, 200);
    assert.deepEqual((await awa.call('/api/modes')).json.agent, { name: 'Awa Branch', email: 'awa@bank.example' });

    // The agent's form asks what identifies the client; the answer links to the request in Studio.
    const served = await awa.call('/api/forms/salary/contract?mode=assisted');
    assert.equal(served.json.selfService, false);
    // Left to the mode, an agent fills pages of questions (DNK-101).
    assert.equal(served.json.layout, 'pages');
    const sent = await awa.call('/api/forms/salary/submissions', {
      mode: 'assisted',
      locale: 'fr',
      answers: { income: 450000, nationalId: 'CM-1984-0042' },
    });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    assert.deepEqual(sent.json.studio, { link: 'https://studio.bank.example/en/projects/request/?p=credit&r=q-9' });
    assert.equal(toStudio.length, 1);
    const [request] = toStudio;
    assert.ok(request);
    assert.equal(request.mode, 'assisted');
    assert.equal(request.locale, 'fr');
    assert.deepEqual(request.agent, { name: 'Awa Branch', email: 'awa@bank.example' });
    assert.deepEqual(request.answers, { income: 450000, nationalId: 'CM-1984-0042' });

    // Someone with the second step but outside the agents' workspace is not an agent.
    const kofi = new Browser(branch, '203.0.113.122');
    await kofi.call('/api/auth/sign-up/email', {
      name: 'Kofi',
      email: 'kofi.agent@bank.example',
      password: 'a long enough password',
    });
    const kofiUri = String(
      (await kofi.call('/api/auth/two-factor/enable', { password: 'a long enough password' })).json.totpURI,
    );
    assert.equal((await kofi.call('/api/auth/two-factor/verify-totp', { code: totp(kofiUri) })).status, 200);
    assert.equal((await kofi.call('/api/modes')).json.agent, null);
  });

  it('imports an XLSForm as a draft, listing what it leaves, and exports forms as XLSForm (DNK-72)', async () => {
    const owner = new Browser(server, '203.0.113.70');
    await owner.call('/api/auth/sign-in/email', { email: 'amina@bank.example', password: 'a brand new long password' });
    const workspace = String(
      (await owner.call('/api/auth/organization/create', { name: 'Surveys', slug: 'surveys-1' })).json.id,
    );
    const forms_ = `/api/workspaces/${workspace}/forms`;
    const cookie = [...owner.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const upload = (body: Uint8Array<ArrayBuffer>) =>
      server.request(`${ORIGIN}${forms_}/import`, { method: 'POST', headers: { cookie }, body });

    const workbook = await writeXlsForm(
      {
        settings: [{ form_title: 'Household survey', form_id: 'Household_2026' }],
        choices: [
          { list_name: 'crops', name: 'maize', 'label::English (en)': 'Maize', 'label::French (fr)': 'Maïs' },
          { list_name: 'crops', name: 'rice', 'label::English (en)': 'Rice', 'label::French (fr)': 'Riz' },
        ],
        survey: [
          { type: 'begin_group', name: 'home', label: 'Home' },
          { type: 'integer', name: 'people', label: 'People', required: 'yes', constraint: '. >= 1' },
          { type: 'select_multiple crops', name: 'crops', label: 'Crops' },
          { type: 'geopoint', name: 'where', label: 'Where' },
          { type: 'end_group', name: '' },
        ],
      },
      [],
    );
    assert.equal((await new Browser(server).call(`${forms_}/import`, {})).status, 401);
    const imported = await upload(workbook);
    assert.equal(imported.status, 201);
    const body = (await imported.json()) as {
      form: { id: string; key: string; contract: unknown };
      unsupported: { row: number; name: string }[];
    };
    assert.equal(body.form.key, 'household-2026');
    assert.deepEqual(
      body.unsupported.map((entry) => [entry.row, entry.name]),
      [[5, 'where']],
    );
    const draft = draftOf(body.form.contract);
    assert.deepEqual(
      draft?.pages.flatMap((page) => page.questions.map((question) => [question.key, question.kind])),
      [
        ['people', 'number'],
        ['crops', 'multiple'],
      ],
    );

    // The same id again: another key is drawn.
    const again = (await (await upload(workbook)).json()) as { form: { key: string } };
    assert.match(again.form.key, /^form-[0-9a-f]{6}$/);

    assert.equal((await upload(new TextEncoder().encode('not a workbook'))).status, 422);

    // Out again, as a workbook that reads back.
    const exported = await server.request(`${ORIGIN}${forms_}/${body.form.id}/xlsform`, { headers: { cookie } });
    assert.equal(exported.status, 200);
    assert.equal(exported.headers.get('content-disposition'), 'attachment; filename="household-2026.xlsx"');
    const read = await readXlsForm(new Uint8Array(await exported.arrayBuffer()));
    assert.deepEqual(
      read.survey.filter((row) => row.name === 'people').map((row) => [row.type, row.required, row.constraint]),
      [['integer', 'yes', '. >= 1']],
    );
    assert.equal(read.settings[0]?.form_id, 'household-2026');

    // A form the server serves, not from the editor, goes out the same way.
    const served = await server.request('/api/forms/contact/xlsform');
    assert.equal(served.status, 200);
    const contact = await readXlsForm(new Uint8Array(await served.arrayBuffer()));
    assert.ok(contact.survey.some((row) => row.type === 'text' && row.name === 'email'));
    assert.equal((await server.request('/api/forms/nothing/xlsform')).status, 404);
  });
});
