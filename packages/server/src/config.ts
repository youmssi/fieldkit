/**
 * fieldkit-server's settings, read once at start from `FIELDKIT_*` variables. Each form names its
 * source (a JSON Schema file, or a release published in Donka) and, optionally, a webhook. A missing or
 * malformed required setting stops the server with the variable's name: there is no silent
 * default for anything that decides where answers go.
 */
import { readFileSync } from 'node:fs';

import { ContractError, LAYOUTS, readContract, type Layout } from '@donka/fieldkit-core';

import { BrandError, FIELDKIT_BRAND, LOGO_MAX_BYTES, readBrand, type Brand } from './brand.ts';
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
  /**
   * How the page asks: one question per screen or pages of questions; `null` leaves it to the
   * contract's `x-donka.form.layout`, then to the mode (DNK-101).
   */
  layout: Layout | null;
  /** The message shown instead of the questions once the form is closed; `null` while it is open. */
  closed: Texts | null;
  /** Sites allowed to show the form in an iframe (`frame-ancestors`); none by default. */
  embed: string[];
  /** A form built in the editor: its responses are kept by Fieldkit (DNK-98). */
  stored?: { id: string; version: number };
}

export interface Texts {
  en: string;
  fr: string;
}

/** What the portal says around its forms: the organisation's headline, and the consent a respondent gives. */
export interface Portal {
  headline: Texts | null;
  /** Shown on each form's page with a box to tick before the questions; `null` asks for none. */
  consent: Texts | null;
  /**
   * The consent an applicant ticks to leave a phone number for a call back after the result
   * (DNK-80); `null` offers no call back. Offered only on Donka forms whose requests go to Studio.
   */
  callback: Texts | null;
}

/**
 * Every decision of a Donka project that Studio lists in the portal (`x-donka.form.catalogue`),
 * found in the Runtime's rules document: the catalogue follows Studio with nothing set here.
 */
export interface CatalogueSetting {
  project: string;
  webhook: string | null;
  layout: Layout | null;
  closed: Texts | null;
  embed: string[];
}

export { LAYOUTS, type Layout };

export interface Config {
  forms: FormSetting[];
  catalogues: CatalogueSetting[];
  /** The Donka Runtime; `null` when no form comes from Donka. */
  runtime: { url: string; token: string } | null;
  /**
   * Donka Studio's intake route (DNK-93): each request a Runtime answered goes there, with a
   * decision-log token of the Runtime's environment. `null` when Studio receives none.
   */
  studio: { url: string; token: string } | null;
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
  portal: Portal;
  /**
   * The domains the portal answers on (`credit.bank.example`); a request naming another gets
   * "not found". Empty answers on any, for a local trial.
   */
  publicHosts: string[];
  /**
   * Hosted Fieldkit (DNK-99): owners add their own domains and point them at `target`; a domain
   * proven by its DNS TXT record shows the workspace's portal. `null` when owners add none.
   */
  customDomains: { target: string } | null;
  /** Sign-in and workspaces (DNK-96); `null` without a database, when only forms are served. */
  accounts: AccountsConfig | null;
  /**
   * Who fills a form (DNK-93): the applicant alone (`selfService`), and branch agents with a
   * client (`assisted`): members of one workspace, signed in with a second step. On a bank's
   * internal network only, self-service is off.
   */
  modes: { selfService: boolean; assisted: { workspace: string } | null };
  /**
   * The pages say the service runs on a free plan that sleeps when idle, so the first answer can
   * be slow (the public demo). Off unless asked for: an organisation's own Fieldkit never says it.
   */
  freePlan: boolean;
}

export interface AccountsConfig {
  databaseUrl: string;
  /** The key session cookies and tokens are signed with. */
  secret: string;
  /** The address people open Fieldkit at; links in emails and the OpenID callback use it. */
  publicUrl: string;
  /** An `smtp://` or `smtps://` URL, and the sender of password resets and invitations. */
  mail: { url: string; from: string };
  /** The organisation's OpenID Connect provider; `null` for email and password only. */
  oidc: { issuer: string; clientId: string; clientSecret: string; name: string } | null;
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

function optionalSecret(env: Env, name: string): string | null {
  return env[name] || env[`${name}_FILE`] ? secret(env, name) : null;
}

function origin(raw: string, name: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return url.origin;
    }
  } catch {
    // Reported below.
  }
  throw new ConfigError(`${name}: expected an http(s) address, got ${JSON.stringify(raw)}`);
}

function accounts(env: Env): AccountsConfig | null {
  const databaseUrl = optionalSecret(env, 'FIELDKIT_DATABASE_URL');
  if (databaseUrl === null) {
    return null;
  }
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    throw new ConfigError('FIELDKIT_DATABASE_URL: expected a postgres:// URL');
  }
  const authSecret = secret(env, 'FIELDKIT_AUTH_SECRET');
  if (authSecret.length < 32) {
    throw new ConfigError('FIELDKIT_AUTH_SECRET: at least 32 characters');
  }
  if (!env.FIELDKIT_PUBLIC_URL) {
    throw new ConfigError('FIELDKIT_PUBLIC_URL: required with a database, e.g. https://forms.example.org');
  }
  const mailUrl = secret(env, 'FIELDKIT_SMTP_URL');
  if (!/^smtps?:\/\//.test(mailUrl)) {
    throw new ConfigError('FIELDKIT_SMTP_URL: expected an smtp:// or smtps:// URL');
  }
  const from = env.FIELDKIT_MAIL_FROM;
  if (!from || !/^[^\s@]+@[^\s@]+$|<[^\s@]+@[^\s@]+>$/.test(from)) {
    throw new ConfigError('FIELDKIT_MAIL_FROM: required with a database, e.g. "Forms <forms@example.org>"');
  }
  let oidc: AccountsConfig['oidc'] = null;
  if (env.FIELDKIT_OIDC_ISSUER) {
    const clientId = env.FIELDKIT_OIDC_CLIENT_ID;
    if (!clientId) {
      throw new ConfigError('FIELDKIT_OIDC_CLIENT_ID: required with FIELDKIT_OIDC_ISSUER');
    }
    oidc = {
      issuer: env.FIELDKIT_OIDC_ISSUER.replace(/\/+$/, ''),
      clientId,
      clientSecret: secret(env, 'FIELDKIT_OIDC_CLIENT_SECRET'),
      name: env.FIELDKIT_OIDC_NAME || 'your organisation',
    };
    origin(oidc.issuer, 'FIELDKIT_OIDC_ISSUER');
  }
  return {
    databaseUrl,
    secret: authSecret,
    publicUrl: origin(env.FIELDKIT_PUBLIC_URL, 'FIELDKIT_PUBLIC_URL'),
    mail: { url: mailUrl, from },
    oidc,
  };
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

function texts(value: unknown, at: string): Texts {
  if (typeof value === 'string' && value.trim() !== '') {
    return { en: value.trim(), fr: value.trim() };
  }
  if (isObject(value)) {
    const en = typeof value.en === 'string' ? value.en.trim() : '';
    const fr = typeof value.fr === 'string' ? value.fr.trim() : '';
    if (en !== '' || fr !== '') {
      return { en: en || fr, fr: fr || en };
    }
  }
  throw new ConfigError(`${at}: a text, or {"en": …, "fr": …}`);
}

const DEFAULT_CLOSED: Texts = {
  en: 'This form is closed and no longer takes answers.',
  fr: 'Ce formulaire est fermé et ne reçoit plus de réponses.',
};

/** `closed`: `true` for the default message, a text for one's own; absent or `false` while open. */
function closedOf(value: unknown, at: string): Texts | null {
  if (value === undefined || value === false) {
    return null;
  }
  return value === true ? DEFAULT_CLOSED : texts(value, `${at}.closed`);
}

const ORIGIN = /^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/;

/** `embed`: the sites (`https://www.bank.example`) that may show the form in an iframe. */
function embedOf(value: unknown, at: string): string[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || value.some((origin) => typeof origin !== 'string' || !ORIGIN.test(origin))) {
    throw new ConfigError(`${at}.embed: a list of https origins, e.g. ["https://www.bank.example"]`);
  }
  return value as string[];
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
    const { key, webhook, layout = null, catalogue } = entry;
    const closed = closedOf(entry.closed, at);
    const embed = embedOf(entry.embed, at);
    if (webhook !== undefined && (typeof webhook !== 'string' || !/^https?:\/\/[^/]/.test(webhook))) {
      throw new ConfigError(`${at}.webhook: an http(s) URL`);
    }
    if (layout !== null && !LAYOUTS.includes(layout as Layout)) {
      throw new ConfigError(`${at}.layout: "questions" (one question per screen) or "pages"`);
    }
    if (catalogue !== undefined) {
      if (typeof catalogue !== 'string' || catalogue === '') {
        throw new ConfigError(`${at}.catalogue: the Donka project whose catalogue is listed`);
      }
      if (key !== undefined || entry.file !== undefined || entry.decision !== undefined) {
        throw new ConfigError(`${at}: a catalogue lists its own forms; give it no key, file or decision`);
      }
      listed.catalogues.push({
        project: catalogue,
        webhook: webhook ?? null,
        layout: layout as Layout | null,
        closed,
        embed,
      });
      return;
    }
    if (typeof key !== 'string' || !KEY.test(key)) {
      throw new ConfigError(`${at}.key: lowercase letters, digits and dashes`);
    }
    if (seen.has(key)) {
      throw new ConfigError(`${name}: ${key} appears twice`);
    }
    seen.add(key);
    listed.forms.push({
      key,
      source: source(entry, at),
      webhook: webhook ?? null,
      layout: layout as Layout | null,
      closed,
      embed,
    });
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
  if (body.byteLength > LOGO_MAX_BYTES) {
    throw new ConfigError('FIELDKIT_BRAND_LOGO_FILE: at most 512 KB');
  }
  return { body, type };
}

function portal(env: Env): Portal {
  const raw = env.FIELDKIT_PORTAL;
  if (!raw) {
    return { headline: null, consent: null, callback: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ConfigError('FIELDKIT_PORTAL: not valid JSON');
  }
  if (!isObject(parsed)) {
    throw new ConfigError('FIELDKIT_PORTAL: an object, e.g. {"headline":{"en":…,"fr":…},"consent":{"en":…,"fr":…}}');
  }
  return {
    headline: parsed.headline === undefined ? null : texts(parsed.headline, 'FIELDKIT_PORTAL.headline'),
    consent: parsed.consent === undefined ? null : texts(parsed.consent, 'FIELDKIT_PORTAL.consent'),
    callback: parsed.callback === undefined ? null : texts(parsed.callback, 'FIELDKIT_PORTAL.callback'),
  };
}

const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;

function publicHosts(env: Env): string[] {
  const hosts = (env.FIELDKIT_PUBLIC_HOSTS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  const wrong = hosts.find((host) => !HOST.test(host));
  if (wrong !== undefined) {
    throw new ConfigError(`FIELDKIT_PUBLIC_HOSTS: ${JSON.stringify(wrong)} is not a domain name`);
  }
  return hosts;
}

function customDomains(env: Env, accounts: AccountsConfig | null): Config['customDomains'] {
  const target = env.FIELDKIT_CUSTOM_DOMAINS_TARGET?.trim().toLowerCase();
  if (!target) {
    return null;
  }
  if (!HOST.test(target) || target.includes(':')) {
    throw new ConfigError(`FIELDKIT_CUSTOM_DOMAINS_TARGET: ${JSON.stringify(target)} is not a domain name`);
  }
  if (accounts === null) {
    throw new ConfigError(
      'FIELDKIT_CUSTOM_DOMAINS_TARGET: needs FIELDKIT_DATABASE_URL, where owners add their domains',
    );
  }
  return { target };
}

function flag(env: Env, name: string): boolean {
  const raw = (env[name] ?? '').trim().toLowerCase();
  if (raw === '' || raw === 'false') {
    return false;
  }
  if (raw === 'true') {
    return true;
  }
  throw new ConfigError(`${name}: true or false, got ${JSON.stringify(env[name])}`);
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
  let studio: Config['studio'] = null;
  if (env.FIELDKIT_STUDIO_URL) {
    if (runtime === null) {
      throw new ConfigError(
        'FIELDKIT_STUDIO_URL: Studio receives requests the Runtime answered; no form comes from Donka',
      );
    }
    if (!/^https?:\/\//.test(env.FIELDKIT_STUDIO_URL)) {
      throw new ConfigError('FIELDKIT_STUDIO_URL: an http(s) URL');
    }
    studio = { url: env.FIELDKIT_STUDIO_URL.replace(/\/+$/, ''), token: secret(env, 'FIELDKIT_STUDIO_TOKEN') };
  }
  const owners = accounts(env);
  return {
    forms: listed,
    catalogues,
    runtime,
    studio,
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
    portal: portal(env),
    publicHosts: publicHosts(env),
    customDomains: customDomains(env, owners),
    accounts: owners,
    modes: modes(env, owners),
    freePlan: flag(env, 'FIELDKIT_FREE_PLAN'),
  };
}

function modes(env: Env, accounts: AccountsConfig | null): Config['modes'] {
  const listed = (env.FIELDKIT_MODES ?? 'self_service')
    .split(',')
    .map((mode) => mode.trim())
    .filter(Boolean);
  if (listed.length === 0 || listed.some((mode) => mode !== 'self_service' && mode !== 'assisted')) {
    throw new ConfigError('FIELDKIT_MODES: self_service, assisted, or both separated by a comma');
  }
  if (!listed.includes('assisted')) {
    return { selfService: true, assisted: null };
  }
  if (accounts === null) {
    throw new ConfigError('FIELDKIT_MODES: assisted needs FIELDKIT_DATABASE_URL, where agents sign in');
  }
  const workspace = env.FIELDKIT_AGENTS_WORKSPACE?.trim();
  if (!workspace) {
    throw new ConfigError(
      'FIELDKIT_AGENTS_WORKSPACE: required with the assisted mode, the workspace whose members are agents',
    );
  }
  return { selfService: listed.includes('self_service'), assisted: { workspace } };
}
