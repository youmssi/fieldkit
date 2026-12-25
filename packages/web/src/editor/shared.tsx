/** What the editor's screens share: the server's form records, its calls and its notices. */
import { text, type Locale, type Texts } from '@donka/fieldkit-core';
import { Alert, AlertDescription } from '@donka/fieldkit-ui/components/alert';
import { type ReactNode } from 'react';

/** A form of the workspace as the server lists it. */
export interface Summary {
  id: string;
  key: string;
  title: unknown;
  updatedAt: string;
  version: number | null;
  publishedAt: string | null;
  retentionDays: number;
  responses: number;
}

export interface Stored extends Summary {
  contract: Record<string, unknown>;
}

interface Reply<T> {
  status: number;
  data: T | null;
  error: string | null;
}

export async function call<T>(path: string, method = 'GET', body?: unknown): Promise<Reply<T>> {
  try {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const value: unknown = response.status === 204 ? null : await response.json().catch(() => null);
    const error =
      !response.ok && typeof value === 'object' && value !== null && 'error' in value ? String(value.error) : null;
    return { status: response.status, data: response.ok ? (value as T) : null, error };
  } catch {
    return { status: 0, data: null, error: 'unavailable' };
  }
}

export const formsPath = (workspace: string) => `/api/workspaces/${encodeURIComponent(workspace)}/forms`;
export const editorPath = (workspace: string, id: string) =>
  `/account/workspaces/${encodeURIComponent(workspace)}/forms/${encodeURIComponent(id)}`;

export function titleText(title: unknown, locale: Locale, fallback: string): string {
  if (typeof title === 'object' && title !== null && 'en' in title && 'fr' in title) {
    const value = text(title as Texts, locale);
    return value === '' ? fallback : value;
  }
  return fallback;
}
export function Notice({ children, tone = 'status' }: { children: ReactNode; tone?: 'status' | 'alert' }) {
  return (
    <Alert role={tone} variant={tone === 'alert' ? 'destructive' : 'default'}>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
