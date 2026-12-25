/**
 * Donka Studio's intake route (DNK-93): once the Runtime has answered a form drawn from a Donka
 * release, the request goes to Studio, which answers with where a member opens it. The token is a
 * decision-log token of the Runtime's environment and is sent from here only.
 *
 * The first attempt is made while the respondent waits, so the link can be shown. When Studio
 * cannot be reached, the request is kept and sent again after each configured wait, with the same
 * reference, which Studio stores once; the respondent is told Studio will receive it.
 */
import type { Fetch } from './runtime.ts';
import { referenceHeaders } from './request-id.ts';

export interface IntakeRequest {
  releaseId: string;
  decisionKey: string;
  decisionId: string | null;
  reference: string;
  mode: 'self_service' | 'assisted';
  answers: Record<string, unknown>;
  result: unknown;
  consent: { at: string; text: { en: string; fr: string } } | null;
  agent: { name: string; email: string } | null;
  locale: 'en' | 'fr';
  /** The result the applicant was shown (DNK-81), for Studio's follow-up queue. */
  outcome?: 'favourable' | 'review' | 'unfavourable';
  /** The branch the applicant chose, when the form asks (`x-donka.form.branch`). */
  branch?: string | null;
}

export interface Receipt {
  id: string;
  link: string;
}

export interface StudioLog {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
}

/** A phone number an applicant left for a call back, with the consent they gave (DNK-80). */
export interface CallbackRequest {
  reference: string;
  phone: string;
  consent: { at: string; text: { en: string; fr: string } };
}

/** What Studio made of a call-back number: kept, refused as it is, unknown or taken, or unreachable. */
export type CallbackOutcome = 'kept' | 'invalid' | 'not_found' | 'taken' | 'unavailable';

export interface Studio {
  /** Sends a request: Studio's receipt, or `null` when it is kept to be sent again. */
  send(request: IntakeRequest): Promise<Receipt | null>;
  /**
   * Sends a call-back number once, while the applicant waits: it is never kept here nor sent
   * again, so an applicant who sees it failed can try again or call the bank.
   */
  callback(request: CallbackRequest): Promise<CallbackOutcome>;
  /** Resolves once every request kept has been received or given up. */
  settled(): Promise<void>;
}

/** Why Studio will never take this request as it is: sending it again would not help. */
const FINAL = new Set([400, 401, 403, 409, 422]);

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function receiptOf(body: unknown): Receipt | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const { id, link } = body as Record<string, unknown>;
  return typeof id === 'string' && typeof link === 'string' ? { id, link } : null;
}

export function studio(
  /** `delaysMs`: the wait before each attempt after the first. */
  settings: { url: string; token: string; delaysMs: number[]; timeoutMs: number },
  log: StudioLog,
  fetcher: Fetch = fetch,
): Studio {
  const underway = new Set<Promise<void>>();
  const base = settings.url.replace(/\/+$/, '');
  const endpoint = `${base}/api/v1/intake/requests`;

  /** One attempt: the receipt, `'final'` when Studio refused it for good, or `'again'`. */
  async function attempt(body: string, fields: Record<string, unknown>): Promise<Receipt | 'final' | 'again'> {
    try {
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.token}`,
          ...referenceHeaders(),
        },
        body,
        signal: AbortSignal.timeout(settings.timeoutMs),
      });
      if (response.ok) {
        const receipt = receiptOf(await response.json());
        if (receipt !== null) {
          log.info('request received by Studio', { ...fields, id: receipt.id });
          return receipt;
        }
        log.warn('Studio answered without a receipt', fields);
        return 'again';
      }
      let code: unknown = null;
      try {
        code = ((await response.json()) as Record<string, unknown>).code ?? null;
      } catch {
        // An answer without a body says enough with its status.
      }
      log.warn('Studio refused the request', { ...fields, status: response.status, code });
      return FINAL.has(response.status) ? 'final' : 'again';
    } catch (error) {
      log.warn('Studio unavailable', { ...fields, error: String(error) });
      return 'again';
    }
  }

  async function keep(body: string, fields: Record<string, unknown>): Promise<void> {
    for (const [index, delay] of settings.delaysMs.entries()) {
      await wait(Math.max(delay, 1));
      const outcome = await attempt(body, { ...fields, attempt: index + 2 });
      if (outcome !== 'again') {
        return;
      }
    }
    log.warn('request to Studio abandoned', { ...fields, attempts: settings.delaysMs.length + 1 });
  }

  return {
    async send(request) {
      const body = JSON.stringify(request);
      const fields = { reference: request.reference, decision: request.decisionKey };
      const outcome = await attempt(body, { ...fields, attempt: 1 });
      if (outcome === 'final') {
        return null;
      }
      if (outcome !== 'again') {
        return outcome;
      }
      const running = keep(body, fields).finally(() => {
        underway.delete(running);
      });
      underway.add(running);
      return null;
    },
    async callback(request) {
      // The number is never logged: only the reference says which request it was for.
      const fields = { reference: request.reference };
      try {
        const response = await fetcher(`${base}/api/v1/intake/callbacks`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${settings.token}`,
            ...referenceHeaders(),
          },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(settings.timeoutMs),
        });
        const outcome: CallbackOutcome = response.ok
          ? 'kept'
          : response.status === 400
            ? 'invalid'
            : response.status === 404
              ? 'not_found'
              : response.status === 409
                ? 'taken'
                : 'unavailable';
        if (outcome === 'kept') {
          log.info('call-back number sent to Studio', fields);
        } else {
          log.warn('Studio refused a call-back number', { ...fields, status: response.status });
        }
        return outcome;
      } catch (error) {
        log.warn('Studio unavailable for a call-back number', { ...fields, error: String(error) });
        return 'unavailable';
      }
    },
    async settled() {
      await Promise.all([...underway]);
    },
  };
}
