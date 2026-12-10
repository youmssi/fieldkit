/**
 * fieldkit-server's API for the self-service form (ADR-009). It serves each product's contract,
 * checks submitted answers against it, asks the Runtime, and returns only the result wording
 * Studio published with the release, with a reference code.
 */
import {
  check,
  ContractError,
  present,
  presentation,
  readContract,
  selfService,
  toRequest,
  type Answers,
} from '@donka/fieldkit-core';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import type { Config, Product } from './config.ts';
import { clientAddress, limiter, referenceCode } from './limits.ts';
import { checkContract } from './contract-check.ts';
import { servePage } from './page.ts';
import { RuntimeRefused, RuntimeUnavailable, type Runtime } from './runtime.ts';

export interface Log {
  warn(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
}

export interface Dependencies {
  config: Config;
  runtime: Runtime;
  log: Log;
  /** The address of the connection the request came on (the adapter's socket). */
  remote: (context: Context) => string | undefined;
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
  for (const [path, value] of Object.entries(body.answers)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      answers[path] = value;
    } else if (value !== null && value !== undefined) {
      return null;
    }
  }
  return answers;
}

export function app({ config, runtime, log, remote }: Dependencies) {
  const server = new Hono();
  const budget = limiter(config.rateLimit);
  const products = new Map(config.products.map((product) => [product.key, product]));

  server.use(async (context, next) => {
    await next();
    if (!context.res.headers.has('Cache-Control')) {
      context.header('Cache-Control', 'no-store');
    }
    context.header('X-Content-Type-Options', 'nosniff');
    context.header('Referrer-Policy', 'no-referrer');
  });

  server.get('/api/health', (context) => context.json({ status: 'ok' }));

  async function contractFor(product: Product) {
    const contract = await runtime.contract(product);
    const form = selfService(readContract(contract));
    return { contract, form, wording: presentation(contract) };
  }

  server.get('/api/products', async (context) => {
    const listed = [];
    for (const product of config.products) {
      try {
        const { contract } = await contractFor(product);
        const hints = isObject(contract['x-donka']) ? contract['x-donka'] : {};
        const form = isObject(hints.form) ? hints.form : {};
        const title = isObject(form.title) ? form.title : { en: product.key, fr: product.key };
        listed.push({ key: product.key, title });
      } catch (error) {
        log.warn('product unavailable', { product: product.key, error: String(error) });
      }
    }
    return context.json({ products: listed });
  });

  server.get('/api/products/:key/contract', async (context) => {
    const product = products.get(context.req.param('key'));
    if (!product) {
      return context.json({ error: 'not_found' }, 404);
    }
    try {
      const { contract } = await contractFor(product);
      return context.json({ contract });
    } catch (error) {
      log.warn('contract unavailable', { product: product.key, error: String(error) });
      return context.json({ error: 'unavailable' }, 503);
    }
  });

  server.post(
    '/api/products/:key/submissions',
    bodyLimit({ maxSize: 16 * 1024, onError: (context) => context.json({ error: 'too_large' }, 413) }),
    async (context) => {
      const product = products.get(context.req.param('key'));
      if (!product) {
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
      // A field people never see: only an automated client fills it in.
      if (isObject(body) && typeof body.website === 'string' && body.website !== '') {
        log.info('automated submission refused', { product: product.key });
        return context.json({ error: 'invalid' }, 400);
      }
      const answers = answersOf(body);
      if (answers === null) {
        return context.json({ error: 'invalid' }, 400);
      }

      let loaded;
      try {
        loaded = await contractFor(product);
      } catch (error) {
        log.warn('contract unavailable', { product: product.key, error: String(error) });
        return context.json({ error: 'unavailable' }, 503);
      }
      const known = new Set(loaded.form.fields.map((field) => field.path));
      if (Object.keys(answers).some((path) => !known.has(path))) {
        return context.json({ error: 'invalid' }, 400);
      }
      const problems = check(loaded.form, answers);
      if (problems.length === 0) {
        problems.push(...checkContract(loaded.contract, answers));
      }
      if (problems.length > 0) {
        return context.json({ error: 'invalid_answers', problems }, 422);
      }

      const reference = referenceCode();
      try {
        const evaluation = await runtime.evaluate(product, toRequest(answers), reference);
        const result = present(loaded.wording, evaluation.result);
        log.info('pre-qualification decided', {
          product: product.key,
          reference,
          outcome: result.outcome,
          decisionId: evaluation.decisionId,
        });
        return context.json({ reference, ...result });
      } catch (error) {
        if (error instanceof RuntimeRefused) {
          log.warn('runtime refused the request', { product: product.key, reference });
          return context.json({ error: 'invalid_answers', problems: [] }, 422);
        }
        if (error instanceof RuntimeUnavailable || error instanceof ContractError) {
          log.warn('runtime unavailable', { product: product.key, reference, error: String(error) });
          return context.json({ error: 'unavailable' }, 503);
        }
        throw error;
      }
    },
  );

  if (config.webDir !== null) {
    servePage(server, config.webDir);
  }

  server.onError((error, context) => {
    log.warn('unexpected error', { error: String(error) });
    return context.json({ error: 'unavailable' }, 500);
  });

  return server;
}
