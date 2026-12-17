/** The organisation's brand as the page uses it: name, logo, and light, dark or the device's choice. */
import type { Locale, Texts } from '@donka/fieldkit-core';

export interface BrandSummary {
  name: Texts;
  logo: string | null;
  appearance: 'light' | 'dark' | 'device';
  /** The portal's headline above its forms; `null` for none. */
  headline: Texts | null;
  /** What a respondent agrees to before the questions; `null` asks for nothing. */
  consent: Texts | null;
  /** The service runs on a free plan that sleeps when idle (the public demo). */
  freePlan: boolean;
}

/** What the pages say on a free plan, so a slow first answer is not taken for a fault. */
export const FREE_PLAN: Record<Locale, string> = {
  en: 'This demo runs on a free plan that sleeps when nobody uses it: the first answer can take up to a minute.',
  fr: "Cette démo tourne sur une offre gratuite qui se met en veille quand personne ne l'utilise : la première réponse peut prendre jusqu'à une minute.",
};

export const FIELDKIT: BrandSummary = {
  name: { en: 'Fieldkit', fr: 'Fieldkit' },
  logo: null,
  appearance: 'device',
  headline: null,
  consent: null,
  freePlan: false,
};

/** The query naming the form whose workspace's brand to use; empty for the portal's own. */
function formQuery(form: string | null): string {
  return form === null ? '' : `?form=${encodeURIComponent(form)}`;
}

export async function brand(form: string | null = null): Promise<BrandSummary> {
  try {
    const response = await fetch(`/api/brand${formQuery(form)}`);
    return response.ok ? { ...FIELDKIT, ...((await response.json()) as Partial<BrandSummary>) } : FIELDKIT;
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

/** Points the page's theme stylesheet at the brand of a form's workspace, or the portal's own. */
export function pointBrandCss(form: string | null): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href^="/brand.css"]');
  const href = `/brand.css${formQuery(form)}`;
  if (link !== null && link.getAttribute('href') !== href) {
    link.setAttribute('href', href);
  }
}
