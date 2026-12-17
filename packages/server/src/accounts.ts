/**
 * Accounts and workspaces (DNK-96, ADR-010 point 4), built on Better Auth: sign-up, sign-in and
 * sign-out, password reset by email, the organisation's OpenID Connect provider, and workspaces
 * whose members are owners or editors. Respondents never sign in. Every change to a workspace is
 * written to `fieldkit_audit` with who made it.
 *
 * A second sign-in step (an authenticator app's code, or a backup code) can be turned on by each
 * account. A session opened through it says so (`secondStep`): branch agents need one (DNK-93).
 */
import { hash, verify } from '@node-rs/argon2';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { genericOAuth, organization, twoFactor } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements, memberAc, ownerAc } from 'better-auth/plugins/organization/access';
import { createTransport } from 'nodemailer';
import pg from 'pg';

import type { AccountsConfig } from './config.ts';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export interface AccountsLog {
  warn(message: string, fields?: Record<string, unknown>): void;
}

/** Sends through the SMTP server `FIELDKIT_SMTP_URL` names. */
export function smtpMailer({ url, from }: AccountsConfig['mail']): Mailer {
  const transport = createTransport(url);
  return {
    async send(mail) {
      await transport.sendMail({ from, ...mail });
    },
  };
}

/** A header only fieldkit-server sets: the client address it worked out, for the sign-in limits. */
const CLIENT_HEADER = 'x-fieldkit-client';

const access = createAccessControl(defaultStatements);
/** Owners manage the workspace and its members; editors work on its forms. */
export const ROLES = {
  owner: access.newRole(ownerAc.statements),
  editor: access.newRole(memberAc.statements),
};

type Words = Record<'reset' | 'invitation', (link: string, extra: string) => { subject: string; text: string }>;

const WORDS: Record<'en' | 'fr', Words> = {
  en: {
    reset: (link) => ({
      subject: 'Reset your Fieldkit password',
      text: `Someone asked to reset the password of this Fieldkit account.\n\nChoose a new password: ${link}\n\nThe link works for one hour. If you did not ask, ignore this email: your password stays as it is.`,
    }),
    invitation: (link, workspace) => ({
      subject: `Join ${workspace} on Fieldkit`,
      text: `You are invited to the workspace ${workspace} on Fieldkit.\n\nAccept the invitation: ${link}\n\nThe invitation expires in 48 hours.`,
    }),
  },
  fr: {
    reset: (link) => ({
      subject: 'Réinitialisez votre mot de passe Fieldkit',
      text: `Quelqu’un a demandé à réinitialiser le mot de passe de ce compte Fieldkit.\n\nChoisissez un nouveau mot de passe : ${link}\n\nLe lien est valable une heure. Si vous n’avez rien demandé, ignorez ce message : votre mot de passe ne change pas.`,
    }),
    invitation: (link, workspace) => ({
      subject: `Rejoignez ${workspace} sur Fieldkit`,
      text: `Vous êtes invité dans l’espace de travail ${workspace} sur Fieldkit.\n\nAcceptez l’invitation : ${link}\n\nL’invitation expire dans 48 heures.`,
    }),
  },
};

function wordsFor(request: Request | undefined): Words {
  return /^fr\b/i.test(request?.headers.get('accept-language') ?? '') ? WORDS.fr : WORDS.en;
}

function options(config: AccountsConfig, pool: pg.Pool, mailer: Mailer, log: AccountsLog) {
  return {
    database: pool,
    secret: config.secret,
    baseURL: config.publicUrl,
    basePath: '/api/auth',
    trustedOrigins: [config.publicUrl],
    telemetry: { enabled: false },
    logger: {
      level: 'warn' as const,
      log: (level: string, message: string) => {
        log.warn(`accounts: ${message}`, { level });
      },
    },
    advanced: {
      cookiePrefix: 'fieldkit',
      ipAddress: { ipAddressHeaders: [CLIENT_HEADER] },
    },
    rateLimit: {
      enabled: true,
      storage: 'database' as const,
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: 3600, max: 10 },
        '/request-password-reset': { window: 3600, max: 5 },
        '/reset-password': { window: 3600, max: 10 },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      // Argon2id with the library's defaults (19 MiB, 2 passes), as OWASP recommends.
      password: {
        hash: (password: string) => hash(password),
        verify: ({ hash: stored, password }: { hash: string; password: string }) => verify(stored, password),
      },
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }, request?: Request) => {
        await mailer.send({ to: user.email, ...wordsFor(request).reset(url, '') });
      },
    },
    // Another identity never takes over an account that uses the same email.
    account: { accountLinking: { enabled: false } },
    session: {
      additionalFields: { secondStep: { type: 'boolean' as const, defaultValue: false, input: false } },
    },
    databaseHooks: {
      session: {
        create: {
          // Only a session opened by proving the second step counts as one, never a remembered
          // device or the organisation's provider.
          before: (session: Record<string, unknown>, context: { path?: string } | null) =>
            Promise.resolve({
              data: { ...session, secondStep: SECOND_STEP_PATHS.has(context?.path ?? '') },
            }),
        },
      },
    },
    // Reset links are kept as hashes: a copy of the database cannot be used to reset a password.
    verification: { storeIdentifier: 'hashed' as const },
    plugins: [
      twoFactor({ issuer: 'Fieldkit' }),
      organization({
        ac: access,
        roles: ROLES,
        creatorRole: 'owner',
        teams: { enabled: false },
        invitationExpiresIn: 48 * 60 * 60,
        cancelPendingInvitationsOnReInvite: true,
        sendInvitationEmail: async ({ id, email, organization: workspace }, request) => {
          const link = `${config.publicUrl}/account/invitation/${encodeURIComponent(id)}`;
          await mailer.send({ to: email, ...wordsFor(request).invitation(link, workspace.name) });
        },
      }),
      ...(config.oidc === null
        ? []
        : [
            genericOAuth({
              config: [
                {
                  providerId: 'oidc',
                  name: config.oidc.name,
                  discoveryUrl: `${config.oidc.issuer}/.well-known/openid-configuration`,
                  requireIdTokenVerification: true,
                  clientId: config.oidc.clientId,
                  clientSecret: config.oidc.clientSecret,
                  scopes: ['openid', 'email', 'profile'],
                  pkce: true,
                },
              ],
            }),
          ]),
    ],
  };
}

/** The routes that open a session by proving the second step. */
const SECOND_STEP_PATHS = new Set(['/two-factor/verify-totp', '/two-factor/verify-backup-code']);

/** A branch agent: a member of the agents' workspace, signed in with the second step. */
export interface Agent {
  name: string;
  email: string;
}

const AUDIT_TABLE = `
create table if not exists fieldkit_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text,
  workspace text,
  action text not null,
  detail jsonb not null default '{}'
);
create index if not exists fieldkit_audit_workspace on fieldkit_audit (workspace, at);
`;

/** The workspace requests that change something, and the fields worth keeping from each. */
const AUDITED = new Set([
  'create',
  'update',
  'delete',
  'invite-member',
  'cancel-invitation',
  'accept-invitation',
  'reject-invitation',
  'update-member-role',
  'remove-member',
  'leave',
]);
const KEPT = ['organizationId', 'memberId', 'memberIdOrEmail', 'invitationId', 'email', 'role', 'name'];

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function jsonOf(source: Request | Response): Promise<Json> {
  try {
    const value: unknown = await source.clone().json();
    return isObject(value) ? value : {};
  } catch {
    return {};
  }
}

function workspaceOf(body: Json, reply: Json): string | null {
  for (const candidate of [
    body.organizationId,
    reply.organizationId,
    isObject(reply.invitation) ? reply.invitation.organizationId : undefined,
    isObject(reply.member) ? reply.member.organizationId : undefined,
    // A created workspace answers with itself.
    typeof reply.slug === 'string' ? reply.id : undefined,
  ]) {
    if (typeof candidate === 'string') {
      return candidate;
    }
  }
  return null;
}

export type Accounts = Awaited<ReturnType<typeof accounts>>;

/** The oldest PostgreSQL major version Fieldkit runs on (DNK-104). */
export const MIN_POSTGRES_MAJOR = 18;

/** The major version in PostgreSQL's `server_version_num`: 180001 is 18.1. */
export function postgresMajor(versionNum: string): number {
  return Math.floor(Number(versionNum) / 10_000);
}

/** Refuses a PostgreSQL older than the one Fieldkit supports, naming both versions. */
async function checkVersion(pool: pg.Pool): Promise<void> {
  const { rows } = await pool.query<{ server_version_num: string }>('show server_version_num');
  const major = postgresMajor(rows[0]?.server_version_num ?? '0');
  if (major < MIN_POSTGRES_MAJOR) {
    throw new Error(`PostgreSQL ${major} is not supported: Fieldkit needs PostgreSQL ${MIN_POSTGRES_MAJOR} or later`);
  }
}

/**
 * Connects to PostgreSQL, brings its tables up to date and returns the request handler for
 * `/api/auth/*`. `client` is the address fieldkit-server worked out for the request.
 */
export async function accounts(config: AccountsConfig, mailer: Mailer, log: AccountsLog) {
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
  await checkVersion(pool);
  const settings = options(config, pool, mailer, log);
  const { runMigrations } = await getMigrations(settings);
  await runMigrations();
  await pool.query(AUDIT_TABLE);
  const auth = betterAuth(settings);

  async function audit(request: Request, response: Response, name: string, actor: string | null): Promise<void> {
    if (!response.ok) {
      return;
    }
    const body = await jsonOf(request);
    const reply = await jsonOf(response);
    const detail: Json = {};
    for (const key of KEPT) {
      if (typeof body[key] === 'string') {
        detail[key] = body[key];
      }
    }
    try {
      await pool.query('insert into fieldkit_audit (actor, workspace, action, detail) values ($1, $2, $3, $4)', [
        actor,
        workspaceOf(body, reply),
        `workspace.${name}`,
        detail,
      ]);
    } catch (error) {
      log.warn('audit write failed', { action: name, error: String(error) });
    }
  }

  return {
    auth,
    pool,
    /** Whether the organisation's OpenID Connect provider is offered, and under which name. */
    oidc: config.oidc === null ? null : config.oidc.name,
    async handle(request: Request, client: string): Promise<Response> {
      const headers = new Headers(request.headers);
      headers.set(CLIENT_HEADER, client);
      const forwarded = new Request(request, { headers });
      const path = new URL(request.url).pathname;
      const name = path.startsWith('/api/auth/organization/') ? path.slice('/api/auth/organization/'.length) : '';
      if (request.method !== 'POST' || !AUDITED.has(name)) {
        return auth.handler(forwarded);
      }
      // Who acts is read before the request, which may end their membership.
      const session = await auth.api.getSession({ headers }).catch(() => null);
      const copy = forwarded.clone();
      const response = await auth.handler(forwarded);
      await audit(copy, response, name, session?.user.id ?? null);
      return response;
    },
    /** The agent the request comes from, or `null`: not signed in, no second step, not a member. */
    async agent(headers: Headers, workspace: string): Promise<Agent | null> {
      const session = await auth.api.getSession({ headers }).catch(() => null);
      if (session === null || (session.session as { secondStep?: unknown }).secondStep !== true) {
        return null;
      }
      const member = await pool.query(
        'select 1 from member m join organization o on o.id = m."organizationId" where o.slug = $1 and m."userId" = $2',
        [workspace, session.user.id],
      );
      return member.rowCount === 0 ? null : { name: session.user.name, email: session.user.email };
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
