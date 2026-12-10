/**
 * Accounts and workspaces (DNK-96) against a real PostgreSQL: `FIELDKIT_TEST_DATABASE_URL` names
 * an empty database the tests may reset. Without it these tests are skipped.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';

import { accounts, app, FIELDKIT_BRAND, loadConfig, type Accounts, type Config, type Mail } from '../src/index.ts';

const DATABASE = process.env.FIELDKIT_TEST_DATABASE_URL;
const ORIGIN = 'http://forms.test';

const base: Config = {
  runtime: null,
  catalogues: [],
  forms: [],
  webhookSecret: null,
  webhookDelaysMs: [0],
  brand: FIELDKIT_BRAND,
  logo: null,
  portal: { headline: null, consent: null },
  publicHosts: [],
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
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const headers: Record<string, string> = { origin: ORIGIN, 'accept-language': language };
    if (this.cookies.size > 0) {
      headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    const response = await this.server.request(
      `${ORIGIN}${path}`,
      {
        method: body === undefined ? 'GET' : 'POST',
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

describe('accounts and workspaces (DNK-96)', { skip: DATABASE === undefined }, () => {
  const mails: Mail[] = [];
  let signIn: Accounts;
  let server: ReturnType<typeof app>;
  let provider: Awaited<ReturnType<typeof identityProvider>>;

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
    signIn = await accounts(settings, { send: (mail) => Promise.resolve(void mails.push(mail)) }, silent);
    server = app({
      config: { ...base, accounts: settings },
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
});
