import { describe, expect, it } from 'vitest';

import { WORDS as ACCOUNT } from '../src/account/words.ts';
import { KIND_WORDS, WORDS as EDITOR } from '../src/editor/words.ts';

/** Every key, nested ones with their path, so a missing translation names itself. */
function keys(value: unknown, path = ''): string[] {
  if (typeof value !== 'object' || value === null) return [path];
  return Object.entries(value).flatMap(([key, inner]) => keys(inner, path === '' ? key : `${path}.${key}`));
}

/** Each wording that is a function, called with sample values, so none throws or comes back empty. */
function spoken(value: unknown): string[] {
  if (typeof value === 'function') return [String((value as (...args: unknown[]) => unknown)('Owner', 'Sheet', 'x'))];
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(spoken);
  return typeof value === 'string' ? [value] : [];
}

describe('the account and editor wordings (DNK-96, DNK-97)', () => {
  it.each([
    ['account', ACCOUNT],
    ['editor', EDITOR],
    ['question kinds', KIND_WORDS],
  ])('say the same things in English and French: %s', (_name, words) => {
    expect(keys(words.fr).sort()).toEqual(keys(words.en).sort());
  });

  it.each([
    ['account', ACCOUNT],
    ['editor', EDITOR],
  ])('give no empty wording: %s', (_name, words) => {
    for (const locale of ['en', 'fr'] as const) {
      for (const line of spoken(words[locale])) expect(line.trim()).not.toBe('');
    }
  });
});
