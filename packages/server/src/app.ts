/**
 * fieldkit-server's API (ADR-009, ADR-010). It serves each form's contract, from a JSON Schema file
 * or a release published in Donka, checks submitted answers against it and returns a reference
 * code. A Donka form is decided by the Runtime and answered with only the wording Studio published
 * with the release; a form with a webhook also has each submission delivered there, signed.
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

import { brandCss } from './brand.ts';
import type { Config, FormSetting } from './config.ts';
import { clientAddress, limiter, referenceCode } from './limits.ts';
import { checkContract } from './contract-check.ts';
import { servePage } from './page.ts';
import { RuntimeRefused, RuntimeUnavailable, type Runtime } from './runtime.ts';
import type { Webhooks } from './webhooks.ts';

export interface Log {
  warn(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
}

export interface Dependencies {
  config: Config;
  /** The Donka Runtime; `null` when no form comes from Donka. */
  runtime: Runtime | null;
  /** Webhook delivery; `null` when no form has a webhook. */
  webhooks: Webhooks | null;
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

export function app({ config, runtime, webhooks, log, remote }: Dependencies) {
  const server = new Hono();
  const budget = limiter(config.rateLimit);
  const forms = new Map(config.forms.map((form) => [form.key, form]));

  server.use(async (context, next) => {
    await next();
    if (!context.res.headers.has('Cache-Control')) {
      context.header('Cache-Control', 'no-store');
    }
    context.header('X-Content-Type-Options', 'nosniff');
    context.header('Referrer-Policy', 'no-referrer');
  });

  server.get('/api/health', (context) => context.json({ status: 'ok' }));

  // The organisation's brand: its name, logo and appearance for the page, and the theme
  // variables it replaces. Read on every page load, so a short cache keeps a change quick.
  server.get('/api/brand', (context) =>
    context.json({
      name: config.brand.name,
      logo: config.logo === null ? null : '/brand/logo',
      appearance: config.brand.appearance,
    }),
  );
  const css = brandCss(config.brand);
  server.get('/brand.css', (context) => {
    context.header('Cache-Control', 'public, max-age=300');
    return context.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8' });
  });
  server.get('/brand/logo', (context) => {
    if (config.logo === null) {
      return context.json({ error: 'not_found' }, 404);
    }
    context.header('Cache-Control', 'public, max-age=300');
    // An SVG logo opened on its own must not run anything on this origin.
    context.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return context.body(new Uint8Array(config.logo.body), 200, { 'Content-Type': config.logo.type });
  });

  // A Donka release's self-service form leaves out identifying fields (ADR-009); a form from a
  // file asks everything its contract describes.
  async function contractFor(setting: FormSetting) {
    const { source } = setting;
    if (source.kind === 'file') {
      return { contract: source.contract, form: readContract(source.contract) };
    }
    if (runtime === null) {
      throw new RuntimeUnavailable('no Runtime is configured');
    }
    const contract = await runtime.contract(source);
    return { contract, form: selfService(readContract(contract)) };
  }

  server.get('/api/forms', async (context) => {
    const listed = [];
    for (const setting of config.forms) {
      try {
        const { contract } = await contractFor(setting);
        const hints = isObject(contract['x-donka']) ? contract['x-donka'] : {};
        const form = isObject(hints.form) ? hints.form : {};
        const title = isObject(form.title) ? form.title : { en: setting.key, fr: setting.key };
        listed.push({ key: setting.key, title });
      } catch (error) {
        log.warn('form unavailable', { form: setting.key, error: String(error) });
      }
    }
    return context.json({ forms: listed });
  });

  server.get('/api/forms/:key/contract', async (context) => {
    const setting = forms.get(context.req.param('key'));
    if (!setting) {
      return context.json({ error: 'not_found' }, 404);
    }
    try {
      const { contract } = await contractFor(setting);
      // A Donka release decides, and its page leaves out identifying fields as the server does.
      const donka = setting.source.kind === 'donka';
      return context.json({ contract, selfService: donka, decides: donka, layout: setting.layout });
    } catch (error) {
      log.warn('contract unavailable', { form: setting.key, error: String(error) });
      return context.json({ error: 'unavailable' }, 503);
    }
  });

  server.post(
    '/api/forms/:key/submissions',
    bodyLimit({ maxSize: 16 * 1024, onError: (context) => context.json({ error: 'too_large' }, 413) }),
    async (context) => {
      const setting = forms.get(context.req.param('key'));
      if (!setting) {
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
        log.info('automated submission refused', { form: setting.key });
        return context.json({ error: 'invalid' }, 400);
      }
      const answers = answersOf(body);
      if (answers === null) {
        return context.json({ error: 'invalid' }, 400);
      }

      let loaded;
      try {
        loaded = await contractFor(setting);
      } catch (error) {
        log.warn('contract unavailable', { form: setting.key, error: String(error) });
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
      const request = toRequest(answers);
      const { source } = setting;
      let reply: Json = { reference };
      let outcome: string | null = null;
      if (source.kind === 'donka' && runtime !== null) {
        try {
          const evaluation = await runtime.evaluate(source, request, reference);
          const result = present(presentation(loaded.contract), evaluation.result);
          outcome = result.outcome;
          reply = { reference, ...result };
          log.info('submission decided', {
            form: setting.key,
            reference,
            outcome,
            decisionId: evaluation.decisionId,
          });
        } catch (error) {
          if (error instanceof RuntimeRefused) {
            log.warn('runtime refused the request', { form: setting.key, reference });
            return context.json({ error: 'invalid_answers', problems: [] }, 422);
          }
          if (error instanceof RuntimeUnavailable || error instanceof ContractError) {
            log.warn('runtime unavailable', { form: setting.key, reference, error: String(error) });
            return context.json({ error: 'unavailable' }, 503);
          }
          throw error;
        }
      } else {
        log.info('submission received', { form: setting.key, reference });
      }
      if (setting.webhook !== null && webhooks !== null) {
        webhooks.send(setting.webhook, {
          form: setting.key,
          reference,
          submittedAt: new Date().toISOString(),
          answers: request,
          outcome,
        });
      }
      return context.json(reply);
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
