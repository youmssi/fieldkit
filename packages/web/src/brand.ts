/** The organisation's brand as the page uses it: name, logo, and light, dark or the device's choice. */
import type { Texts } from '@donka/fieldkit-core';

export interface BrandSummary {
  name: Texts;
  logo: string | null;
  appearance: 'light' | 'dark' | 'device';
}

export const FIELDKIT: BrandSummary = { name: { en: 'Fieldkit', fr: 'Fieldkit' }, logo: null, appearance: 'device' };

export async function brand(): Promise<BrandSummary> {
  try {
    const response = await fetch('/api/brand');
    return response.ok ? ((await response.json()) as BrandSummary) : FIELDKIT;
  } catch {
    return FIELDKIT;
  }
}

/** Sets the `dark` class the theme reads; follows the device when the brand leaves it the choice. */
export function applyAppearance(appearance: BrandSummary['appearance']): () => void {
  const root = document.documentElement;
  if (appearance !== 'device') {
    root.classList.toggle('dark', appearance === 'dark');
    return () => undefined;
  }
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const follow = () => root.classList.toggle('dark', query.matches);
  follow();
  query.addEventListener('change', follow);
  return () => {
    query.removeEventListener('change', follow);
  };
}
