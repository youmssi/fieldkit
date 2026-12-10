/**
 * A form's responses as CSV (DNK-98): UTF-8 with a byte order mark so spreadsheets read accents,
 * a header row, every cell quoted, and lines ending in CRLF. A cell a spreadsheet would read as a
 * formula (starting with `=`, `+`, `-`, `@`, a tab or a carriage return) starts with `'` instead,
 * as OWASP advises against CSV injection.
 */
import type { StoredResponse } from './stored.ts';

const FORMULA = /^[=+\-@\t\r]/;

function text(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return value === undefined || value === null ? '' : JSON.stringify(value);
}

/** One cell: a list is joined with `; `, a formula is neutralised, quotes are doubled. */
export function cell(value: unknown): string {
  const raw = Array.isArray(value) ? value.map((one) => text(one)).join('; ') : text(value);
  const safe = FORMULA.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * The CSV of some responses. `columns` are the questions' answer names, in the latest version's
 * order; answers to questions an earlier version had come after them.
 */
export function responsesCsv(columns: string[], responses: StoredResponse[]): string {
  const all = [...columns];
  for (const response of responses) {
    for (const name of Object.keys(response.answers)) {
      if (!all.includes(name)) {
        all.push(name);
      }
    }
  }
  const lines = [['reference', 'received_at', 'version', ...all].map(cell).join(',')];
  for (const response of responses) {
    lines.push(
      [response.reference, response.receivedAt, response.version, ...all.map((name) => response.answers[name])]
        .map(cell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
