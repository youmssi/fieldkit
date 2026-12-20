/**
 * Abuse limits for the public form: a per-client budget of submissions per minute, and the
 * client's address, read from `X-Forwarded-For` only when the request comes from a trusted proxy.
 */
import { randomInt } from 'node:crypto';

export function clientAddress(remote: string | undefined, forwarded: string | undefined, trusted: string[]): string {
  const direct = remote ?? 'unknown';
  if (!forwarded || !trusted.includes(direct)) {
    return direct;
  }
  // The right-most address a trusted proxy added is the client.
  const hops = forwarded
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean);
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    const hop = hops[index];
    if (hop !== undefined && !trusted.includes(hop)) {
      return hop;
    }
  }
  return direct;
}

export interface Limiter {
  /** Seconds to wait when the client is over budget, or 0 when the request may go on. */
  take(client: string): number;
}

/** A fixed one-minute window per client. */
export function limiter(perMinute: number, now: () => number = Date.now): Limiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    take(client) {
      const time = now();
      if (windows.size > 10_000) {
        for (const [key, window] of windows) {
          if (time - window.start >= 60_000) {
            windows.delete(key);
          }
        }
      }
      const window = windows.get(client);
      if (!window || time - window.start >= 60_000) {
        windows.set(client, { start: time, count: 1 });
        return 0;
      }
      if (window.count >= perMinute) {
        return Math.max(1, Math.ceil((window.start + 60_000 - time) / 1000));
      }
      window.count += 1;
      return 0;
    },
  };
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A reference an applicant can read out at the branch: `FK-` and eight unambiguous characters. */
export function referenceCode(): string {
  let code = '';
  for (let index = 0; index < 8; index += 1) {
    code += ALPHABET.charAt(randomInt(ALPHABET.length));
    if (index === 3) {
      code += '-';
    }
  }
  return `FK-${code}`;
}

/**
 * Whether `phone` reads as a phone number, as Studio checks it (DNK-80): 6 to 15 digits, an
 * optional leading `+`, and spaces, dots, dashes or brackets between them.
 */
export function isPhone(phone: string): boolean {
  const rest = phone.trim().replace(/^\+/, '');
  const digits = rest.replace(/\D/g, '').length;
  return digits >= 6 && digits <= 15 && /^[\d .()-]+$/.test(rest);
}
