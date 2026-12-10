import type { Texts } from '@donka/fieldkit-core';

import type { FormSummary } from './api.ts';

export interface Section {
  /** `null` for the forms no catalogue places. */
  title: Texts | null;
  forms: FormSummary[];
}

/**
 * The forms grouped by their catalogue section, as Studio publishes it: sections in the order of
 * their first entry, entries by their order. Forms no catalogue places come last, untitled.
 */
export function sections(list: FormSummary[]): Section[] {
  const grouped = new Map<string, Section & { order: number }>();
  const placed = list
    .filter((form) => form.catalogue !== null)
    .sort((a, b) => (a.catalogue?.order ?? 0) - (b.catalogue?.order ?? 0));
  for (const form of placed) {
    const section = form.catalogue?.section ?? { en: '', fr: '' };
    const key = `${section.en}\u0000${section.fr}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.forms.push(form);
    } else {
      grouped.set(key, { title: section, order: form.catalogue?.order ?? 0, forms: [form] });
    }
  }
  const result: Section[] = [...grouped.values()].map(({ title, forms }) => ({ title, forms }));
  const rest = list.filter((form) => form.catalogue === null);
  if (rest.length > 0) {
    result.push({ title: null, forms: rest });
  }
  return result;
}
