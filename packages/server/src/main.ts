#!/usr/bin/env node
/** Starts fieldkit-server from its `FIELDKIT_*` settings; a wrong setting stops it with its name. */
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';

import { accounts, smtpMailer } from './accounts.ts';
import { app } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';
import { runtime } from './runtime.ts';
import { studio } from './studio.ts';
import { store } from './stored.ts';
import { webhooks } from './webhooks.ts';

function line(level: string, message: string, fields: Record<string, unknown> = {}): void {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, message, ...fields })}\n`);
}

const log = {
  info: (message: string, fields?: Record<string, unknown>) => {
    line('INFO', message, fields);
  },
  warn: (message: string, fields?: Record<string, unknown>) => {
    line('WARN', message, fields);
  },
};

try {
  const config = loadConfig(process.env);
  const signIn =
    config.accounts === null ? null : await accounts(config.accounts, smtpMailer(config.accounts.mail), log);
  const forms = signIn === null ? null : await store(signIn.pool);
  if (forms !== null) {
    // Responses older than their form keeps them are deleted at start, then every hour.
    const purge = () => {
      forms.purge().then(
        (count) => {
          if (count > 0) {
            log.info('responses past their retention deleted', { count });
          }
        },
        (error: unknown) => {
          log.warn('retention purge failed', { error: String(error) });
        },
      );
    };
    purge();
    setInterval(purge, 60 * 60 * 1000).unref();
  }
  const server = app({
    accounts: signIn,
    stored: forms,
    config,
    runtime:
      config.runtime === null
        ? null
        : runtime({ ...config.runtime, contractTtlMs: config.contractTtlMs, timeoutMs: config.runtimeTimeoutMs }),
    webhooks:
      config.webhookSecret === null
        ? null
        : webhooks(
            { secret: config.webhookSecret, delaysMs: config.webhookDelaysMs, timeoutMs: config.runtimeTimeoutMs },
            log,
          ),
    studio:
      config.studio === null
        ? null
        : studio(
            // The first wait is the first attempt's, made while the respondent waits.
            { ...config.studio, delaysMs: config.webhookDelaysMs.slice(1), timeoutMs: config.runtimeTimeoutMs },
            log,
          ),
    log,
    remote: (context) => getConnInfo(context).remote.address,
  });
  serve({ fetch: server.fetch, hostname: config.host, port: config.port }, (info) => {
    log.info('fieldkit-server listening', { address: info.address, port: info.port, forms: config.forms.length });
  });
} catch (error) {
  if (error instanceof ConfigError) {
    line('ERROR', error.message);
    process.exit(2);
  }
  throw error;
}
