/**
 * fieldkit-server's settings, read once at start from `FIELDKIT_*` variables. A missing or
 * malformed required setting stops the server with the variable's name: there is no silent
 * default for anything that decides where answers go.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface Product {
  /** The product's key in Fieldkit's URLs (`pret-salarie`). */
  key: string;
  /** The Runtime project that serves the release. */
  project: string;
  /** The decision's path in the release (`pret-salarie.json`). */
  decision: string;
}

export interface Config {
  runtimeUrl: string;
  runtimeToken: string;
  products: Product[];
  host: string;
  port: number;
  /** Submissions one client may send per minute. */
  rateLimit: number;
  /** Proxies whose `X-Forwarded-For` names the client; none by default. */
  trustedProxies: string[];
  /** How long a contract read from the Runtime is reused, in milliseconds. */
  contractTtlMs: number;
  runtimeTimeoutMs: number;
  /** The folder of the built page; `null` serves the API only. */
  webDir: string | null;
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

function products(env: Env): Product[] {
  const raw = env.FIELDKIT_PRODUCTS;
  if (!raw) {
    throw new ConfigError(
      'FIELDKIT_PRODUCTS: required, e.g. [{"key":"pret-salarie","project":"credit","decision":"pret-salarie.json"}]',
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ConfigError('FIELDKIT_PRODUCTS: not valid JSON');
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new ConfigError('FIELDKIT_PRODUCTS: expected a non-empty list of products');
  }
  const seen = new Set<string>();
  return parsed.map((item: unknown, index) => {
    const entry = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    const { key, project, decision } = entry;
    if (typeof key !== 'string' || !KEY.test(key)) {
      throw new ConfigError(`FIELDKIT_PRODUCTS[${index}].key: lowercase letters, digits and dashes`);
    }
    if (typeof project !== 'string' || project === '' || typeof decision !== 'string' || decision === '') {
      throw new ConfigError(`FIELDKIT_PRODUCTS[${index}]: project and decision are required`);
    }
    if (seen.has(key)) {
      throw new ConfigError(`FIELDKIT_PRODUCTS: ${key} appears twice`);
    }
    seen.add(key);
    return { key, project, decision };
  });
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
  const runtimeUrl = env.FIELDKIT_RUNTIME_URL;
  if (!runtimeUrl || !/^https?:\/\//.test(runtimeUrl)) {
    throw new ConfigError('FIELDKIT_RUNTIME_URL: required, an http(s) URL');
  }
  return {
    runtimeUrl: runtimeUrl.replace(/\/+$/, ''),
    runtimeToken: secret(env, 'FIELDKIT_RUNTIME_TOKEN'),
    products: products(env),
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
  };
}
