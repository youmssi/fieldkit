/**
 * fieldkit-server's settings, read once at start from `FIELDKIT_*` variables. Each form names its
 * source (a JSON Schema file, or a release published in Donka) and, optionally, a webhook. A missing or
 * malformed required setting stops the server with the variable's name: there is no silent
 * default for anything that decides where answers go.
 */
import { readFileSync } from 'node:fs';

import { ContractError, readContract } from '@donka/fieldkit-core';

import { BrandError, FIELDKIT_BRAND, readBrand, type Brand } from './brand.ts';
import { fileURLToPath } from 'node:url';

/** A form drawn from a release published in Donka: its contract comes from the Runtime, which decides. */
export interface DonkaSource {
  kind: 'donka';
  /** The Runtime project that serves the release. */
  project: string;
  /** The decision's path in the release (`pret-salarie.json`). */
  decision: string;
}

/** A form described by a JSON Schema file with `x-donka` hints, read once at start. */
export interface FileSource {
  kind: 'file';
  path: string;
  contract: Record<string, unknown>;
}

export interface FormSetting {
  /** The form's key in Fieldkit's URLs (`pret-salarie`). */
  key: string;
  source: DonkaSource | FileSource;
  /** Where each submission is also sent, signed; `null` for none. */
  webhook: string | null;
  /** How the public page asks: one question per screen (the default) or pages of questions. */
  layout: Layout;
}

/**
 * Every decision of a Donka project that Studio lists in the portal (`x-donka.form.catalogue`),
 * found in the Runtime's rules document: the catalogue follows Studio with nothing set here.
 */
export interface CatalogueSetting {
  project: string;
  webhook: string | null;
  layout: Layout;
}

export const LAYOUTS = ['questions', 'pages'] as const;
export type Layout = (typeof LAYOUTS)[number];

export interface Config {
  forms: FormSetting[];
  catalogues: CatalogueSetting[];
  /** The Donka Runtime; `null` when no form comes from Donka. */
  runtime: { url: string; token: string } | null;
  /** The key webhook deliveries are signed with; `null` when no form has a webhook. */
  webhookSecret: string | null;
  /** The wait before each delivery attempt, in milliseconds: the first is the first attempt. */
  webhookDelaysMs: number[];
  host: string;
  port: number;
  /** Submissions one client may send per minute. */
  rateLimit: number;
  /** Proxies whose `X-Forwarded-For` names the client; none by default. */
  trustedProxies: string[];
  /** How long a contract read from the Runtime is reused, in milliseconds. */
  contractTtlMs: number;
  /** How long a call to the Runtime or a webhook may take, in milliseconds. */
  runtimeTimeoutMs: number;
  /** The folder of the built page; `null` serves the API only. */
  webDir: string | null;
  /** The organisation's brand; Fieldkit's own when none is set. */
  brand: Brand;
  /** The organisation's logo, read once at start; `null` for none. */
  logo: { body: Uint8Array; type: string } | null;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

type Env = Record<string, string | undefined>;

function secret(env: Env, name: string): string {
  const direct = env[name];
  const file = env[`${name}_FILE`];
  if (direct && file) {
    throw new ConfigError(`${name}: set either ${name} or ${name}_FILE, not both`);
  }
  if (file) {
    try {
      return readFileSync(file, 'utf8').trim();
    } catch {
      throw new ConfigError(`${name}_FILE: cannot read ${file}`);
    }
  }
  if (!direct) {
    throw new ConfigError(`${name}: required`);
  }
  return direct;
}

function positive(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new ConfigError(`${name}: expected a positive whole number, got ${JSON.stringify(raw)}`);
  }
  return value;
}

const KEY = /^[a-z0-9][a-z0-9-]{0,62}$/;
const EXAMPLE =
  '[{"key":"contact","file":"/forms/contact.json","webhook":"https://example.org/hooks/fieldkit"},' +
  '{"key":"pret-salarie","project":"credit","decision":"pret-salarie.json"},{"catalogue":"credit"}]';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function source(entry: Record<string, unknown>, at: string): DonkaSource | FileSource {
  const { project, decision, file } = entry;
  if (typeof file === 'string' && file !== '') {
    if (project !== undefined || decision !== undefined) {
      throw new ConfigError(`${at}: a form comes from a file or from Donka, not both`);
    }
    let contract: unknown;
    try {
      contract = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      throw new ConfigError(`${at}.file: cannot read a JSON document at ${file}`);
    }
    if (!isObject(contract)) {
      throw new ConfigError(`${at}.file: ${file} is not a JSON Schema object`);
    }
    try {
      readContract(contract);
    } catch (error) {
      if (error instanceof ContractError) {
        throw new ConfigError(`${at}.file: ${error.message}`);
      }
      throw error;
    }
    return { kind: 'file', path: file, contract };
  }
  if (typeof project === 'string' && project !== '' && typeof decision === 'string' && decision !== '') {
    return { kind: 'donka', project, decision };
  }
  throw new ConfigError(`${at}: give a file, or a Donka project and decision`);
}

function forms(env: Env): { forms: FormSetting[]; catalogues: CatalogueSetting[] } {
  if (env.FIELDKIT_FORMS && env.FIELDKIT_PRODUCTS) {
    throw new ConfigError('FIELDKIT_FORMS: set either FIELDKIT_FORMS or FIELDKIT_PRODUCTS, not both');
  }
  // FIELDKIT_PRODUCTS is the first release's name for the same list.
  const name = env.FIELDKIT_FORMS ? 'FIELDKIT_FORMS' : 'FIELDKIT_PRODUCTS';
  const raw = env[name];
  if (!raw) {
    throw new ConfigError(`FIELDKIT_FORMS: required, e.g. ${EXAMPLE}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ConfigError(`${name}: not valid JSON`);
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new ConfigError(`${name}: expected a non-empty list of forms`);
  }
  const seen = new Set<string>();
  const listed: { forms: FormSetting[]; catalogues: CatalogueSetting[] } = { forms: [], catalogues: [] };
  parsed.forEach((item: unknown, index) => {
    const at = `${name}[${String(index)}]`;
    const entry = isObject(item) ? item : {};
    const { key, webhook, layout = 'questions', catalogue } = entry;
    if (webhook !== undefined && (typeof webhook !== 'string' || !/^https?:\/\/[^/]/.test(webhook))) {
      throw new ConfigError(`${at}.webhook: an http(s) URL`);
    }
    if (!LAYOUTS.includes(layout as Layout)) {
      throw new ConfigError(`${at}.layout: "questions" (one question per screen) or "pages"`);
    }
    if (catalogue !== undefined) {
      if (typeof catalogue !== 'string' || catalogue === '') {
        throw new ConfigError(`${at}.catalogue: the Donka project whose catalogue is listed`);
      }
      if (key !== undefined || entry.file !== undefined || entry.decision !== undefined) {
        throw new ConfigError(`${at}: a catalogue lists its own forms; give it no key, file or decision`);
      }
      listed.catalogues.push({ project: catalogue, webhook: webhook ?? null, layout: layout as Layout });
      return;
    }
    if (typeof key !== 'string' || !KEY.test(key)) {
      throw new ConfigError(`${at}.key: lowercase letters, digits and dashes`);
    }
    if (seen.has(key)) {
      throw new ConfigError(`${name}: ${key} appears twice`);
    }
    seen.add(key);
    listed.forms.push({ key, source: source(entry, at), webhook: webhook ?? null, layout: layout as Layout });
  });
  return listed;
}

function brand(env: Env): Brand {
  const raw = env.FIELDKIT_BRAND;
  if (!raw) {
    return FIELDKIT_BRAND;
  }
  try {
    return readBrand(JSON.parse(raw));
  } catch (error) {
    if (error instanceof BrandError) {
      throw new ConfigError(`FIELDKIT_BRAND.${error.message}`);
    }
    throw new ConfigError('FIELDKIT_BRAND: not valid JSON');
  }
}

const LOGO_TYPES: Record<string, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
};

function logo(env: Env): Config['logo'] {
  const file = env.FIELDKIT_BRAND_LOGO_FILE;
  if (!file) {
    return null;
  }
  const type = LOGO_TYPES[file.split('.').at(-1)?.toLowerCase() ?? ''];
  if (type === undefined) {
    throw new ConfigError('FIELDKIT_BRAND_LOGO_FILE: a .svg, .png, .webp or .jpg file');
  }
  let body: Uint8Array;
  try {
    body = readFileSync(file);
  } catch {
    throw new ConfigError(`FIELDKIT_BRAND_LOGO_FILE: cannot read ${file}`);
  }
  if (body.byteLength > 512 * 1024) {
    throw new ConfigError('FIELDKIT_BRAND_LOGO_FILE: at most 512 KB');
  }
  return { body, type };
}

function delays(env: Env): number[] {
  const raw = env.FIELDKIT_WEBHOOK_RETRY_SECONDS ?? '0,5,30,120,600';
  const values = raw.split(',').map((part) => Number(part.trim()));
  if (values.length === 0 || values.some((value) => !Number.isInteger(value) || value < 0)) {
    throw new ConfigError(
      `FIELDKIT_WEBHOOK_RETRY_SECONDS: whole seconds separated by commas, got ${JSON.stringify(raw)}`,
    );
  }
  return values.map((value) => value * 1000);
}

function listen(env: Env): { host: string; port: number } {
  const raw = env.FIELDKIT_LISTEN ?? '127.0.0.1:8070';
  const at = raw.lastIndexOf(':');
  const port = Number(raw.slice(at + 1));
  if (at <= 0 || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError(`FIELDKIT_LISTEN: expected host:port, got ${JSON.stringify(raw)}`);
  }
  return { host: raw.slice(0, at), port };
}

export function loadConfig(env: Env): Config {
  const { forms: listed, catalogues } = forms(env);
  let runtime: Config['runtime'] = null;
  if (catalogues.length > 0 || listed.some((form) => form.source.kind === 'donka')) {
    const url = env.FIELDKIT_RUNTIME_URL;
    if (!url || !/^https?:\/\//.test(url)) {
      throw new ConfigError('FIELDKIT_RUNTIME_URL: required for a form from Donka, an http(s) URL');
    }
    runtime = { url: url.replace(/\/+$/, ''), token: secret(env, 'FIELDKIT_RUNTIME_TOKEN') };
  }
  return {
    forms: listed,
    catalogues,
    runtime,
    webhookSecret: [...listed, ...catalogues].some((entry) => entry.webhook !== null)
      ? secret(env, 'FIELDKIT_WEBHOOK_SECRET')
      : null,
    webhookDelaysMs: delays(env),
    ...listen(env),
    rateLimit: positive(env, 'FIELDKIT_RATE_LIMIT', 20),
    trustedProxies: (env.FIELDKIT_TRUSTED_PROXIES ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
    contractTtlMs: positive(env, 'FIELDKIT_CONTRACT_TTL_SECONDS', 60) * 1000,
    runtimeTimeoutMs: positive(env, 'FIELDKIT_RUNTIME_TIMEOUT_SECONDS', 10) * 1000,
    webDir:
      env.FIELDKIT_WEB_DIR === 'none'
        ? null
        : (env.FIELDKIT_WEB_DIR ?? fileURLToPath(new URL('../../web/dist', import.meta.url))),
    brand: brand(env),
    logo: logo(env),
  };
}
