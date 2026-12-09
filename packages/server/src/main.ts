#!/usr/bin/env node
/** Starts fieldkit-server from its `FIELDKIT_*` settings; a wrong setting stops it with its name. */
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';

import { app } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';
import { runtime } from './runtime.ts';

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
  const server = app({
    config,
    runtime: runtime(config),
    log,
    remote: (context) => getConnInfo(context).remote.address,
  });
  serve({ fetch: server.fetch, hostname: config.host, port: config.port }, (info) => {
    log.info('fieldkit-server listening', { address: info.address, port: info.port, products: config.products.length });
  });
} catch (error) {
  if (error instanceof ConfigError) {
    line('ERROR', error.message);
    process.exit(2);
  }
  throw error;
}
