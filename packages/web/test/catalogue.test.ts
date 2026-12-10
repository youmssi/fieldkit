import { describe, expect, it } from 'vitest';

import type { FormSummary } from '../src/api.ts';
import { sections } from '../src/catalogue.ts';

const individuals = { en: 'Individuals', fr: 'Particuliers' };
const businesses = { en: 'Businesses', fr: 'Entreprises' };
const none = { en: '', fr: '' };

function form(key: string, section: typeof individuals | null, order = 0): FormSummary {
  return {
    key,
    title: { en: key, fr: key },
    catalogue: section ? { section, order, summary: none } : null,
    closed: false,
  };
}

describe('sections', () => {
  it('groups forms by their published section, ordered, and puts the forms no catalogue places last', () => {
    const grouped = sections([
      form('contact', null),
      form('salary-loan', individuals, 2),
      form('sme', businesses, 1),
      form('overdraft', individuals, 1),
    ]);
    expect(grouped.map((section) => [section.title?.en ?? null, section.forms.map((item) => item.key)])).toEqual([
      ['Businesses', ['sme']],
      ['Individuals', ['overdraft', 'salary-loan']],
      [null, ['contact']],
    ]);
  });

  it('keeps one untitled group when no form is in a catalogue', () => {
    expect(sections([form('contact', null)])).toEqual([{ title: null, forms: [form('contact', null)] }]);
  });
});
