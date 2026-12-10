/**
 * Forms built in Fieldkit's editor (DNK-97). Each belongs to a workspace; its members (owners
 * and editors) keep a draft and publish it as a new version. The public page serves the latest
 * published version; the draft is never shown to respondents. Every change is written to
 * `fieldkit_audit` with who made it.
 *
 * A draft is kept as the contract itself (draft-07 with `x-donka` hints), the one format every
 * form has: the editor reads it with `draftOf` and writes it with `contractOf`.
 */
import { randomUUID } from 'node:crypto';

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
`;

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
}

export interface StoredForm extends StoredSummary {
  /** The draft, as a contract. */
  contract: Json;
}

export interface Published {
  key: string;
  contract: Json;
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
}

function summaryOf(row: Row): StoredSummary {
  return {
    id: row.id,
    key: row.key,
    title: titleOf(row.draft),
    updatedAt: row.updated_at.toISOString(),
    version: row.version,
    publishedAt: row.published_at === null ? null : row.published_at.toISOString(),
  };
}

const SELECT = `
select f.id, f.key, f.draft, f.updated_at, v.version, v.published_at
from fieldkit_forms f
left join lateral (
  select version, published_at from fieldkit_form_versions where form = f.id order by version desc limit 1
) v on true`;

export type Store = Awaited<ReturnType<typeof store>>;

/**
 * Brings the tables up to date and returns the store. A key the server's own settings use is
 * checked by the caller: those forms always keep their key.
 */
export async function store(pool: pg.Pool) {
  await pool.query(TABLES);

  async function audit(actor: string, workspace: string, action: string, detail: Json): Promise<void> {
    await pool.query('insert into fieldkit_audit (actor, workspace, action, detail) values ($1, $2, $3, $4)', [
      actor,
      workspace,
      `form.${action}`,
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
      change: { contract: unknown; key?: string },
    ): Promise<StoredForm | null> {
      const draft = checkDraft(change.contract);
      if (change.key !== undefined) {
        checkKey(change.key);
      }
      const { rowCount } = await unique(
        () =>
          pool.query(
            `update fieldkit_forms set draft = $3, key = coalesce($4, key), updated_at = now(), updated_by = $5
             where workspace = $1 and id = $2`,
            [workspace, id, draft, change.key ?? null, actor],
          ),
        change.key ?? '',
      );
      if (rowCount === 0) {
        return null;
      }
      await audit(actor, workspace, 'save', { form: id, ...(change.key === undefined ? {} : { key: change.key }) });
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
        `select distinct on (f.id) f.key, v.contract
         from fieldkit_forms f join fieldkit_form_versions v on v.form = f.id
         order by f.id, v.version desc`,
      );
      return rows;
    },
  };
}
