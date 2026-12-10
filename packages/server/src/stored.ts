/**
 * Forms built in Fieldkit's editor (DNK-97). Each belongs to a workspace; its members (owners
 * and editors) keep a draft and publish it as a new version. The public page serves the latest
 * published version; the draft is never shown to respondents. Every change is written to
 * `fieldkit_audit` with who made it.
 *
 * A draft is kept as the contract itself (draft-07 with `x-donka` hints), the one format every
 * form has: the editor reads it with `draftOf` and writes it with `contractOf`.
 */
import { randomBytes, randomUUID } from 'node:crypto';

import { draftOf, problemsOf } from '@donka/fieldkit-core';
import type pg from 'pg';

const TABLES = `
create table if not exists fieldkit_forms (
  id text primary key,
  workspace text not null,
  key text not null unique,
  draft jsonb not null,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text
);
create index if not exists fieldkit_forms_workspace on fieldkit_forms (workspace, updated_at);
create table if not exists fieldkit_form_versions (
  form text not null references fieldkit_forms (id) on delete cascade,
  version integer not null,
  contract jsonb not null,
  published_at timestamptz not null default now(),
  published_by text,
  primary key (form, version)
);
alter table fieldkit_forms add column if not exists retention_days integer not null default 365;
create table if not exists fieldkit_responses (
  id text primary key,
  form text not null references fieldkit_forms (id) on delete cascade,
  version integer not null,
  reference text not null unique,
  received_at timestamptz not null default now(),
  answers jsonb not null
);
create index if not exists fieldkit_responses_form on fieldkit_responses (form, received_at desc);
create table if not exists fieldkit_brands (
  workspace text primary key,
  brand jsonb not null,
  logo bytea,
  logo_type text,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table fieldkit_responses add column if not exists consent jsonb;
create table if not exists fieldkit_domains (
  domain text primary key,
  workspace text not null,
  token text not null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text
);
create index if not exists fieldkit_domains_workspace on fieldkit_domains (workspace);
`;

/** A domain a workspace's portal answers on (DNK-99); `token` is what its DNS TXT record proves. */
export interface Domain {
  domain: string;
  token: string;
  verified: boolean;
}

/** A domain name an owner may add: lowercase labels and a top-level name in letters. */
export const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Another workspace already added this domain. */
export class DomainTaken extends Error {
  override name = 'DomainTaken';
}

/** How long a form keeps its responses, in days: 12 months unless its owners choose otherwise. */
export const RETENTION = { default: 365, min: 30, max: 3650 };

/** A form's address on the page: `/f/<key>`. */
export const FORM_KEY = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

type Json = Record<string, unknown>;

export interface StoredSummary {
  id: string;
  key: string;
  title: unknown;
  updatedAt: string;
  /** The latest published version; `null` before the first publication. */
  version: number | null;
  publishedAt: string | null;
  /** Days its responses are kept before they are deleted. */
  retentionDays: number;
  /** Responses kept now. */
  responses: number;
}

export interface StoredForm extends StoredSummary {
  /** The draft, as a contract. */
  contract: Json;
}

export interface Published {
  id: string;
  workspace: string;
  key: string;
  version: number;
  contract: Json;
}

/** The consent a respondent gave (DNK-93): the words they agreed to, and when. */
export interface Consent {
  at: string;
  text: { en: string; fr: string };
}

export interface StoredResponse {
  id: string;
  reference: string;
  version: number;
  receivedAt: string;
  answers: Json;
  /** `null` when the portal asks for no consent. */
  consent: Consent | null;
}

/** Which responses to read: received between two days (inclusive), or whose reference contains a text. */
/** A workspace's own brand (DNK-100), kept as the server reads it: see `readBrand`. */
export interface StoredBrand {
  brand: Json;
  logo: { body: Uint8Array; type: string } | null;
}

export interface ResponseFilter {
  from?: string;
  to?: string;
  reference?: string;
}

interface ResponseRow {
  id: string;
  reference: string;
  version: number;
  received_at: Date;
  answers: Json;
  consent: Consent | null;
}

function responseOf(row: ResponseRow): StoredResponse {
  return {
    id: row.id,
    reference: row.reference,
    version: row.version,
    receivedAt: row.received_at.toISOString(),
    answers: row.answers,
    consent: row.consent,
  };
}

/** Why a draft is refused: it is not a contract, or not one the editor can open. */
export class DraftRefused extends Error {
  readonly problems: { key: string; problem: string }[];

  constructor(message: string, problems: { key: string; problem: string }[] = []) {
    super(message);
    this.problems = problems;
  }
}

/** A key already used by another form, here or in the server's settings. */
export class KeyTaken extends Error {}

function titleOf(contract: unknown): unknown {
  const hints = (contract as { 'x-donka'?: { form?: { title?: unknown } } })['x-donka'];
  return hints?.form?.title ?? null;
}

/** Checks a draft: a contract the editor can open again (a started one may have no question yet). */
export function checkDraft(contract: unknown): Json {
  if (typeof contract !== 'object' || contract === null || Array.isArray(contract)) {
    throw new DraftRefused('not_a_contract');
  }
  if (draftOf(contract) === null) {
    throw new DraftRefused('not_editable');
  }
  return contract as Json;
}

interface Row {
  id: string;
  key: string;
  draft: Json;
  updated_at: Date;
  version: number | null;
  published_at: Date | null;
  retention_days: number;
  responses: string;
}

function summaryOf(row: Row): StoredSummary {
  return {
    id: row.id,
    key: row.key,
    title: titleOf(row.draft),
    updatedAt: row.updated_at.toISOString(),
    version: row.version,
    publishedAt: row.published_at === null ? null : row.published_at.toISOString(),
    retentionDays: row.retention_days,
    responses: Number(row.responses),
  };
}

const SELECT = `
select f.id, f.key, f.draft, f.updated_at, v.version, v.published_at, f.retention_days,
  (select count(*) from fieldkit_responses where form = f.id) as responses
from fieldkit_forms f
left join lateral (
  select version, published_at from fieldkit_form_versions where form = f.id order by version desc limit 1
) v on true`;

interface BrandRow {
  brand: Json;
  logo: Buffer | null;
  logo_type: string | null;
}

function brandOf(row: BrandRow | undefined): StoredBrand | null {
  if (row === undefined) {
    return null;
  }
  return {
    brand: row.brand,
    logo: row.logo === null || row.logo_type === null ? null : { body: new Uint8Array(row.logo), type: row.logo_type },
  };
}

export type Store = Awaited<ReturnType<typeof store>>;

/**
 * Brings the tables up to date and returns the store. A key the server's own settings use is
 * checked by the caller: those forms always keep their key.
 */
export async function store(pool: pg.Pool) {
  await pool.query(TABLES);

  async function audit(
    actor: string,
    workspace: string,
    action: string,
    detail: Json,
    area: 'form' | 'workspace' = 'form',
  ): Promise<void> {
    await pool.query('insert into fieldkit_audit (actor, workspace, action, detail) values ($1, $2, $3, $4)', [
      actor,
      workspace,
      `${area}.${action}`,
      detail,
    ]);
  }

  function checkKey(key: string): void {
    if (!FORM_KEY.test(key)) {
      throw new DraftRefused('key');
    }
  }

  async function one(workspace: string, id: string): Promise<StoredForm | null> {
    const { rows } = await pool.query<Row>(`${SELECT} where f.workspace = $1 and f.id = $2`, [workspace, id]);
    const row = rows[0];
    return row === undefined ? null : { ...summaryOf(row), contract: row.draft };
  }

  /** Runs a write; a key another form already has is answered as such. */
  async function unique<T>(write: () => Promise<T>, key: string): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new KeyTaken(key);
      }
      throw error;
    }
  }

  return {
    /** Whether a member of the workspace may edit its forms: owners and editors. */
    async canEdit(workspace: string, user: string): Promise<boolean> {
      const { rows } = await pool.query<{ role: string }>(
        'select role from member where "organizationId" = $1 and "userId" = $2',
        [workspace, user],
      );
      return rows.some((row) => row.role.split(',').some((role) => role === 'owner' || role === 'editor'));
    },

    /** Whether the user owns the workspace: only owners change its brand. */
    async isOwner(workspace: string, user: string): Promise<boolean> {
      const { rows } = await pool.query<{ role: string }>(
        'select role from member where "organizationId" = $1 and "userId" = $2',
        [workspace, user],
      );
      return rows.some((row) => row.role.split(',').includes('owner'));
    },

    /** The workspace's brand, or `null` while it uses the installation's. */
    async brand(workspace: string): Promise<StoredBrand | null> {
      const { rows } = await pool.query<BrandRow>(
        'select brand, logo, logo_type from fieldkit_brands where workspace = $1',
        [workspace],
      );
      return brandOf(rows[0]);
    },

    /** The brand of the workspace a form belongs to, for its public page. */
    async brandOfForm(key: string): Promise<StoredBrand | null> {
      const { rows } = await pool.query<BrandRow>(
        `select b.brand, b.logo, b.logo_type from fieldkit_brands b
         join fieldkit_forms f on f.workspace = b.workspace where f.key = $1`,
        [key],
      );
      return brandOf(rows[0]);
    },

    /** Sets the workspace's brand; `logo` `undefined` keeps the current one, `null` removes it. */
    async saveBrand(
      workspace: string,
      actor: string,
      brand: Json,
      logo: StoredBrand['logo'] | undefined,
    ): Promise<void> {
      const keep = logo === undefined;
      await pool.query(
        `insert into fieldkit_brands (workspace, brand, logo, logo_type, updated_by) values ($1, $2, $3, $4, $5)
         on conflict (workspace) do update set brand = excluded.brand, updated_at = now(), updated_by = excluded.updated_by,
           logo = case when $6 then fieldkit_brands.logo else excluded.logo end,
           logo_type = case when $6 then fieldkit_brands.logo_type else excluded.logo_type end`,
        [workspace, brand, logo?.body ?? null, logo?.type ?? null, actor, keep],
      );
      await pool.query('insert into fieldkit_audit (actor, workspace, action, detail) values ($1, $2, $3, $4)', [
        actor,
        workspace,
        'workspace.brand',
        { logo: keep ? 'kept' : logo === null ? 'none' : logo.type },
      ]);
    },

    /** Goes back to the installation's brand. */
    async removeBrand(workspace: string, actor: string): Promise<void> {
      const { rowCount } = await pool.query('delete from fieldkit_brands where workspace = $1', [workspace]);
      if ((rowCount ?? 0) > 0) {
        await pool.query('insert into fieldkit_audit (actor, workspace, action, detail) values ($1, $2, $3, $4)', [
          actor,
          workspace,
          'workspace.brand.remove',
          {},
        ]);
      }
    },

    async domains(workspace: string): Promise<Domain[]> {
      const { rows } = await pool.query<{ domain: string; token: string; verified: boolean }>(
        `select domain, token, verified_at is not null as verified from fieldkit_domains
         where workspace = $1 order by created_at`,
        [workspace],
      );
      return rows;
    },

    /** Adds a domain to prove; one another workspace has added is refused. */
    async addDomain(workspace: string, actor: string, domain: string): Promise<Domain> {
      const token = randomBytes(16).toString('hex');
      try {
        await pool.query(
          'insert into fieldkit_domains (domain, workspace, token, created_by) values ($1, $2, $3, $4)',
          [domain, workspace, token, actor],
        );
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new DomainTaken(domain);
        }
        throw error;
      }
      await audit(actor, workspace, 'domain.add', { domain }, 'workspace');
      return { domain, token, verified: false };
    },

    async markVerified(workspace: string, actor: string, domain: string): Promise<boolean> {
      const { rowCount } = await pool.query(
        'update fieldkit_domains set verified_at = coalesce(verified_at, now()) where workspace = $1 and domain = $2',
        [workspace, domain],
      );
      if ((rowCount ?? 0) > 0) {
        await audit(actor, workspace, 'domain.verify', { domain }, 'workspace');
      }
      return (rowCount ?? 0) > 0;
    },

    async removeDomain(workspace: string, actor: string, domain: string): Promise<boolean> {
      const { rowCount } = await pool.query('delete from fieldkit_domains where workspace = $1 and domain = $2', [
        workspace,
        domain,
      ]);
      if ((rowCount ?? 0) > 0) {
        await audit(actor, workspace, 'domain.remove', { domain }, 'workspace');
      }
      return (rowCount ?? 0) > 0;
    },

    /** The workspace whose portal a proven domain shows; `null` for any other domain. */
    async portalOf(domain: string): Promise<string | null> {
      const { rows } = await pool.query<{ workspace: string }>(
        'select workspace from fieldkit_domains where domain = $1 and verified_at is not null',
        [domain],
      );
      return rows[0]?.workspace ?? null;
    },

    async list(workspace: string): Promise<StoredSummary[]> {
      const { rows } = await pool.query<Row>(`${SELECT} where f.workspace = $1 order by f.updated_at desc`, [
        workspace,
      ]);
      return rows.map(summaryOf);
    },

    get: one,

    async create(workspace: string, actor: string, key: string, contract: unknown): Promise<StoredForm> {
      checkKey(key);
      const draft = checkDraft(contract);
      const id = randomUUID();
      await unique(
        () =>
          pool.query(
            `insert into fieldkit_forms (id, workspace, key, draft, created_by, updated_by) values ($1, $2, $3, $4, $5, $5)`,
            [id, workspace, key, draft, actor],
          ),
        key,
      );
      await audit(actor, workspace, 'create', { form: id, key });
      return (await one(workspace, id)) as StoredForm;
    },

    /** Saves the draft and, when given, a new key; `null` when the workspace has no such form. */
    async save(
      workspace: string,
      actor: string,
      id: string,
      change: { contract: unknown; key?: string; retentionDays?: number },
    ): Promise<StoredForm | null> {
      const draft = checkDraft(change.contract);
      if (change.key !== undefined) {
        checkKey(change.key);
      }
      const days = change.retentionDays;
      if (days !== undefined && !(Number.isInteger(days) && days >= RETENTION.min && days <= RETENTION.max)) {
        throw new DraftRefused('retention');
      }
      const { rowCount } = await unique(
        () =>
          pool.query(
            `update fieldkit_forms set draft = $3, key = coalesce($4, key), retention_days = coalesce($6, retention_days),
               updated_at = now(), updated_by = $5
             where workspace = $1 and id = $2`,
            [workspace, id, draft, change.key ?? null, actor, days ?? null],
          ),
        change.key ?? '',
      );
      if (rowCount === 0) {
        return null;
      }
      await audit(actor, workspace, 'save', {
        form: id,
        ...(change.key === undefined ? {} : { key: change.key }),
        ...(days === undefined ? {} : { retentionDays: days }),
      });
      return one(workspace, id);
    },

    /** Publishes the draft as the next version, once it has no problem left. */
    async publish(workspace: string, actor: string, id: string): Promise<StoredForm | null> {
      const form = await one(workspace, id);
      if (form === null) {
        return null;
      }
      const draft = draftOf(form.contract);
      const problems = draft === null ? [{ key: '', problem: 'not_editable' }] : problemsOf(draft);
      if (problems.length > 0) {
        throw new DraftRefused('problems', problems);
      }
      const { rows } = await pool.query<{ version: number }>(
        `insert into fieldkit_form_versions (form, version, contract, published_by)
         select $1, coalesce(max(version), 0) + 1, $2, $3 from fieldkit_form_versions where form = $1
         returning version`,
        [id, form.contract, actor],
      );
      await audit(actor, workspace, 'publish', { form: id, key: form.key, version: rows[0]?.version });
      return one(workspace, id);
    },

    async remove(workspace: string, actor: string, id: string): Promise<boolean> {
      const { rows } = await pool.query<{ key: string }>(
        'delete from fieldkit_forms where workspace = $1 and id = $2 returning key',
        [workspace, id],
      );
      const removed = rows[0];
      if (removed === undefined) {
        return false;
      }
      await audit(actor, workspace, 'delete', { form: id, key: removed.key });
      return true;
    },

    /** The latest published version of each form, for the public page. */
    async published(): Promise<Published[]> {
      const { rows } = await pool.query<Published>(
        `select distinct on (f.id) f.id, f.workspace, f.key, v.version, v.contract
         from fieldkit_forms f join fieldkit_form_versions v on v.form = f.id
         order by f.id, v.version desc`,
      );
      return rows;
    },

    /** Keeps a response to a published version (DNK-98). */
    async record(
      form: string,
      version: number,
      reference: string,
      answers: Json,
      consent: Consent | null = null,
    ): Promise<void> {
      await pool.query(
        'insert into fieldkit_responses (id, form, version, reference, answers, consent) values ($1, $2, $3, $4, $5, $6)',
        [randomUUID(), form, version, reference, answers, consent],
      );
    },

    /** The contract of the latest published version, whose questions are the responses' columns. */
    async latestContract(workspace: string, id: string): Promise<Json | null> {
      const { rows } = await pool.query<{ contract: Json }>(
        `select v.contract from fieldkit_form_versions v join fieldkit_forms f on f.id = v.form
         where f.workspace = $1 and f.id = $2 order by v.version desc limit 1`,
        [workspace, id],
      );
      return rows[0]?.contract ?? null;
    },

    /**
     * The form's responses, newest first, and how many match; `null` when the workspace has no
     * such form. A `limit` of `null` reads them all, for an export. Who read them is audited.
     */
    async responses(
      workspace: string,
      actor: string,
      id: string,
      filter: ResponseFilter,
      page: { limit: number | null; offset: number },
      action: 'responses.list' | 'responses.export',
    ): Promise<{ total: number; responses: StoredResponse[] } | null> {
      if ((await one(workspace, id)) === null) {
        return null;
      }
      const where = ['form = $1'];
      const values: unknown[] = [id];
      const at = () => `$${String(values.length)}`;
      if (filter.from !== undefined) {
        values.push(filter.from);
        where.push(`received_at >= ${at()}::date`);
      }
      if (filter.to !== undefined) {
        values.push(filter.to);
        where.push(`received_at < ${at()}::date + 1`);
      }
      if (filter.reference !== undefined && filter.reference !== '') {
        values.push(filter.reference.toUpperCase());
        where.push(`strpos(reference, ${at()}) > 0`);
      }
      const clause = where.join(' and ');
      const counted = await pool.query<{ total: string }>(
        `select count(*) as total from fieldkit_responses where ${clause}`,
        values,
      );
      values.push(page.limit);
      const limit = at();
      values.push(page.offset);
      const offset = at();
      const { rows } = await pool.query<ResponseRow>(
        `select id, reference, version, received_at, answers, consent from fieldkit_responses where ${clause}
         order by received_at desc, id limit ${limit} offset ${offset}`,
        values,
      );
      await audit(actor, workspace, action, { form: id, ...filter, count: rows.length });
      return { total: Number(counted.rows[0]?.total ?? 0), responses: rows.map(responseOf) };
    },

    /** One response in full; who opened it is audited. */
    async response(workspace: string, actor: string, id: string, response: string): Promise<StoredResponse | null> {
      const { rows } = await pool.query<ResponseRow>(
        `select r.id, r.reference, r.version, r.received_at, r.answers, r.consent
         from fieldkit_responses r join fieldkit_forms f on f.id = r.form
         where f.workspace = $1 and f.id = $2 and r.id = $3`,
        [workspace, id, response],
      );
      const row = rows[0];
      if (row === undefined) {
        return null;
      }
      await audit(actor, workspace, 'response.read', { form: id, response, reference: row.reference });
      return responseOf(row);
    },

    async removeResponse(workspace: string, actor: string, id: string, response: string): Promise<boolean> {
      const { rows } = await pool.query<{ reference: string }>(
        `delete from fieldkit_responses r using fieldkit_forms f
         where f.id = r.form and f.workspace = $1 and f.id = $2 and r.id = $3 returning r.reference`,
        [workspace, id, response],
      );
      const removed = rows[0];
      if (removed === undefined) {
        return false;
      }
      await audit(actor, workspace, 'response.delete', { form: id, response, reference: removed.reference });
      return true;
    },

    /** Removes the responses older than their form keeps them; returns how many went. */
    async purge(): Promise<number> {
      const { rowCount } = await pool.query(
        `delete from fieldkit_responses r using fieldkit_forms f
         where f.id = r.form and r.received_at < now() - make_interval(days => f.retention_days)`,
      );
      return rowCount ?? 0;
    },
  };
}
