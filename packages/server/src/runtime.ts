/**
 * The Runtime, as fieldkit-server uses it: read the published release's contract for a decision,
 * and evaluate a request. The token is sent from here only; the browser never sees it.
 */
import type { Config, Product } from './config.ts';

export type Fetch = typeof fetch;

export class RuntimeUnavailable extends Error {
  override name = 'RuntimeUnavailable';
}

/** The Runtime refused the request against the decision's contract. */
export class RuntimeRefused extends Error {
  override name = 'RuntimeRefused';
}

export interface Evaluation {
  result: unknown;
  decisionId: string | null;
  releaseId: string | null;
}

export interface Runtime {
  contract(product: Product): Promise<Record<string, unknown>>;
  evaluate(product: Product, request: Record<string, unknown>, reference: string): Promise<Evaluation>;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The decision's declared input contract in the Runtime's rules document, if it declares one. */
export function contractIn(document: unknown, decision: string): Record<string, unknown> | null {
  if (!isObject(document) || !isObject(document.paths)) {
    return null;
  }
  const operation = document.paths[`/evaluate/${decision}`];
  if (!isObject(operation) || !isObject(operation.post)) {
    return null;
  }
  const meta = operation.post['x-gorules'];
  if (!isObject(meta) || meta.hasInputSchema !== true) {
    return null;
  }
  const body = operation.post.requestBody;
  const schema = isObject(body) && isObject(body.content) ? body.content['application/json'] : undefined;
  const context =
    isObject(schema) && isObject(schema.schema) && isObject(schema.schema.properties)
      ? schema.schema.properties.context
      : undefined;
  return isObject(context) ? context : null;
}

export function runtime(config: Config, fetcher: Fetch = fetch): Runtime {
  const cache = new Map<string, { at: number; contract: Record<string, unknown> }>();

  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await fetcher(`${config.runtimeUrl}${path}`, {
        ...init,
        headers: { 'X-Access-Token': config.runtimeToken, ...(init.headers as Record<string, string>) },
        signal: AbortSignal.timeout(config.runtimeTimeoutMs),
      });
    } catch (error) {
      throw new RuntimeUnavailable(error instanceof Error ? error.message : 'unreachable');
    }
  }

  return {
    async contract(product) {
      const cached = cache.get(product.key);
      if (cached && Date.now() - cached.at < config.contractTtlMs) {
        return cached.contract;
      }
      const response = await call(`/api/rules/${encodeURIComponent(product.project)}`);
      if (!response.ok) {
        throw new RuntimeUnavailable(`rules document answered ${response.status}`);
      }
      const contract = contractIn(await response.json(), product.decision);
      if (contract === null) {
        throw new RuntimeUnavailable(`${product.decision} declares no input contract in ${product.project}`);
      }
      cache.set(product.key, { at: Date.now(), contract });
      return contract;
    },

    async evaluate(product, request, reference) {
      const path = `/api/projects/${encodeURIComponent(product.project)}/evaluate/${product.decision
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`;
      const response = await call(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Donka-Reference': reference },
        body: JSON.stringify({ context: request }),
      });
      if (response.status === 400 || response.status === 422) {
        throw new RuntimeRefused(`the Runtime refused the request (${response.status})`);
      }
      if (!response.ok) {
        throw new RuntimeUnavailable(`evaluate answered ${response.status}`);
      }
      const body = (await response.json()) as Record<string, unknown>;
      const details = isObject(body.details) ? body.details : {};
      return {
        result: body.result,
        decisionId: response.headers.get('x-decision-id'),
        releaseId: typeof details.releaseId === 'string' ? details.releaseId : null,
      };
    },
  };
}
