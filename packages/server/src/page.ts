/**
 * Serves the page built by `@donka/fieldkit-web`. Every path that is not under `/api` gets the
 * page; built assets are served from `assets/` with long caching, as their names change with
 * their content. Files are read only from inside the page's folder.
 */
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

import type { Env, Hono } from 'hono';

import { frameAncestors } from './portal.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

/** The page loads only its own files and calls only this server; `frame` lists who may embed it. */
export function contentSecurityPolicy(frame: string[] = []): string {
  return POLICY.map((directive) =>
    directive.startsWith('frame-ancestors') ? `frame-ancestors ${frameAncestors(frame)}` : directive,
  ).join('; ');
}

const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // The form sets its progress bar's width inline.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
];

/** The policy of a page no other site may embed. */
export const CONTENT_SECURITY_POLICY = contentSecurityPolicy();

export function servePage<E extends Env>(
  server: Hono<E>,
  folder: string,
  embedders: (path: string) => Promise<string[]> = () => Promise.resolve([]),
): void {
  const root = resolve(folder);

  async function file(path: string): Promise<{ body: Buffer; type: string } | null> {
    const target = resolve(root, `.${path}`);
    if (target !== root && !target.startsWith(root + sep)) {
      return null;
    }
    try {
      return { body: await readFile(target), type: TYPES[extname(target)] ?? 'application/octet-stream' };
    } catch {
      return null;
    }
  }

  server.get('*', async (context, next) => {
    const path = context.req.path;
    if (path.startsWith('/api/')) {
      return next();
    }
    if (path.startsWith('/assets/')) {
      const found = await file(path);
      if (!found) {
        return context.notFound();
      }
      context.header('Cache-Control', 'public, max-age=31536000, immutable');
      return context.body(new Uint8Array(found.body), 200, { 'Content-Type': found.type });
    }
    const page = await file('/index.html');
    if (!page) {
      return context.text('The page is not built: run the web package build.', 503);
    }
    const frame = await embedders(path);
    context.header('Content-Security-Policy', contentSecurityPolicy(frame));
    if (frame.length === 0) {
      context.header('X-Frame-Options', 'DENY');
    }
    return context.body(new Uint8Array(page.body), 200, { 'Content-Type': page.type });
  });
}
