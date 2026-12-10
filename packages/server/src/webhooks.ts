/**
 * Webhook destinations: each submission to a form with a webhook is posted there as JSON, signed so
 * the receiver can prove it came from this server and is fresh. A failed delivery is retried after
 * each configured wait and logged at every attempt; the respondent never waits for it.
 *
 * Signature: `Fieldkit-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`, keyed with
 * `FIELDKIT_WEBHOOK_SECRET`. A receiver recomputes it and refuses a `t` older than a few minutes.
 */
import { createHmac } from 'node:crypto';

import type { Fetch } from './runtime.ts';

export interface Delivery {
  form: string;
  reference: string;
  submittedAt: string;
  /** The answers, nested as the form's contract describes them. */
  answers: Record<string, unknown>;
  /** The outcome a Donka decision gave, or `null` for a form without a decision. */
  outcome: string | null;
  /** The consent the respondent gave, or `null` when the portal asks for none (DNK-93). */
  consent: { at: string; text: { en: string; fr: string } } | null;
}

export interface WebhookLog {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
}

export interface Webhooks {
  send(url: string, delivery: Delivery): void;
  /** Resolves once every delivery under way has succeeded or been given up. */
  settled(): Promise<void>;
}

export function signature(secret: string, body: string, seconds: number): string {
  const digest = createHmac('sha256', secret)
    .update(`${String(seconds)}.${body}`)
    .digest('hex');
  return `t=${String(seconds)},v1=${digest}`;
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function webhooks(
  settings: { secret: string; delaysMs: number[]; timeoutMs: number },
  log: WebhookLog,
  fetcher: Fetch = fetch,
  now: () => number = Date.now,
): Webhooks {
  const underway = new Set<Promise<void>>();

  async function deliver(url: string, delivery: Delivery): Promise<void> {
    const body = JSON.stringify(delivery);
    const fields = { form: delivery.form, reference: delivery.reference, url };
    for (const [index, delay] of settings.delaysMs.entries()) {
      if (delay > 0) {
        await wait(delay);
      }
      const attempt = index + 1;
      try {
        const response = await fetcher(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Fieldkit-Signature': signature(settings.secret, body, Math.floor(now() / 1000)),
          },
          body,
          signal: AbortSignal.timeout(settings.timeoutMs),
        });
        if (response.ok) {
          log.info('webhook delivered', { ...fields, attempt });
          return;
        }
        log.warn('webhook delivery failed', { ...fields, attempt, status: response.status });
      } catch (error) {
        log.warn('webhook delivery failed', { ...fields, attempt, error: String(error) });
      }
    }
    log.warn('webhook delivery abandoned', { ...fields, attempts: settings.delaysMs.length });
  }

  return {
    send(url, delivery) {
      const running = deliver(url, delivery).finally(() => {
        underway.delete(running);
      });
      underway.add(running);
    },
    async settled() {
      await Promise.all([...underway]);
    },
  };
}
