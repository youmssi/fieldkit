/**
 * Request references (DNK-116, the service standard shared with Studio and the Runtime): every
 * request has an `X-Request-Id`, the caller's when it is safe, a new one otherwise. It is sent
 * back, written in the request's log line and its error body, and passed to the Runtime and
 * Studio when fieldkit-server calls them for that request, so one reference follows an answer
 * from the form to the decision.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export const REQUEST_ID = 'X-Request-Id';

const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

const scope = new AsyncLocalStorage<string>();

/** The caller's reference when it is letters, digits, `-` and `_`, 64 at most; a new one otherwise. */
export function referenceOf(header: string | undefined): string {
  return header !== undefined && SAFE.test(header) ? header : randomUUID();
}

/** Runs `work` with `id` as the reference of the request being answered. */
export function withReference<T>(id: string, work: () => Promise<T>): Promise<T> {
  return scope.run(id, work);
}

/** The header that passes the current request's reference on, when there is one. */
export function referenceHeaders(): Record<string, string> {
  const id = scope.getStore();
  return id === undefined ? {} : { [REQUEST_ID]: id };
}

/** What an error code means, for clients that show the message as it is. */
const MESSAGES: Record<string, string> = {
  not_found: 'Not found.',
  forbidden: 'This account may not do that.',
  unauthorized: 'Sign in first.',
  too_large: 'The request is too large.',
  invalid: 'The request is not valid.',
  rate_limited: 'Too many requests. Try again in a moment.',
  key_taken: 'This key is already used.',
  agent_required: 'An agent must be named for an assisted form.',
  brand_refused: 'This brand cannot be used.',
  closed: 'This form is closed.',
  consent_required: 'Consent is required.',
  domain_taken: 'This domain is already used.',
  invalid_answers: 'Some answers are not valid.',
  invalid_domain: 'This domain is not valid.',
  not_proven: 'The domain is not proven yet.',
  self_service_off: 'This form is filled with an agent only.',
  invalid_phone: 'This phone number is not valid.',
  taken: 'A number was already left for this request.',
  unavailable: 'A service this form needs did not answer. Try again in a moment.',
};

/**
 * Completes an error body to the standard: `code` (the `error` value in capitals), `message` and
 * `requestId`, keeping `error` and every other field for the clients that read them.
 */
export function standardError(body: unknown, status: number, id: string): Record<string, unknown> | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return null;
  }
  const fields = { ...(body as Record<string, unknown>) };
  const error = typeof fields.error === 'string' ? fields.error : null;
  if (typeof fields.code !== 'string') {
    fields.code = error === null ? `HTTP_${status}` : error.toUpperCase();
  }
  if (typeof fields.message !== 'string') {
    fields.message = (error !== null ? MESSAGES[error] : undefined) ?? `The request failed (${status}).`;
  }
  fields.requestId = id;
  return fields;
}
