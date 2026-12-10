/**
 * An organisation's brand on Fieldkit's own theme (ADR-011): its name, logo, main colour, font,
 * corner radius and appearance. The server turns it into the theme's CSS variables (`/brand.css`),
 * so a brand needs no build, and refuses a main colour people could not read.
 */
export const FONTS = {
  system: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  inter: "'Inter Variable', ui-sans-serif, system-ui, sans-serif",
  'ibm-plex-sans': "'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif",
  'source-serif': "'Source Serif 4 Variable', ui-serif, Georgia, serif",
} as const;

export type Font = keyof typeof FONTS;
export type Appearance = 'light' | 'dark' | 'device';

export interface Brand {
  /** The organisation's name, shown beside the logo and in the page title. */
  name: { en: string; fr: string };
  /** `#rrggbb`, or `null` for Fieldkit's own colour. */
  primary: string | null;
  /** The main colour on a dark background; `null` lightens `primary` just enough. */
  primaryDark: string | null;
  font: Font;
  /** The corner radius in rem; `null` for Fieldkit's own. */
  radius: number | null;
  appearance: Appearance;
}

export const FIELDKIT_BRAND: Brand = {
  name: { en: 'Fieldkit', fr: 'Fieldkit' },
  primary: null,
  primaryDark: null,
  font: 'system',
  radius: null,
  appearance: 'device',
};

/** Fieldkit's backgrounds, light and dark (Mist), that a main colour must stand out from. */
const LIGHT_BACKGROUND = '#ffffff';
const DARK_BACKGROUND = '#0d1113';
const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#0d1113';

const HEX = /^#[0-9a-f]{6}$/i;

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** The WCAG contrast ratio between two `#rrggbb` colours, from 1 to 21. */
export function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** The text colour that reads best on a main colour, if one reaches WCAG AA (4.5:1). */
export function textOn(colour: string): string | null {
  const best = contrast(colour, LIGHT_TEXT) >= contrast(colour, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
  return contrast(colour, best) >= 4.5 ? best : null;
}

/** Mixes a colour with white, by `share` from 0 to 1. */
function mixWithWhite(hex: string, share: number): string {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16);
    return Math.round(value + (255 - value) * share)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** The main colour for dark mode: the colour itself, lightened just enough to stand out (3:1). */
export function forDark(hex: string): string {
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mixWithWhite(hex, step / 20);
    if (contrast(candidate, DARK_BACKGROUND) >= 3 && textOn(candidate) !== null) {
      return candidate;
    }
  }
  return '#ffffff';
}

export class BrandError extends Error {
  override name = 'BrandError';
}

function colour(value: unknown, field: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string' || !HEX.test(value)) {
    throw new BrandError(`${field}: a colour written #rrggbb`);
  }
  return value.toLowerCase();
}

/**
 * Reads a brand, refusing what would be unreadable: button text must reach 4.5:1 on the main
 * colour, and the main colour 3:1 against each background the appearance can show.
 */
export function readBrand(raw: unknown): Brand {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new BrandError('expected an object');
  }
  const entry = raw as Record<string, unknown>;
  const name =
    typeof entry.name === 'string' && entry.name.trim() !== ''
      ? { en: entry.name.trim(), fr: entry.name.trim() }
      : typeof entry.name === 'object' &&
          entry.name !== null &&
          typeof (entry.name as Record<string, unknown>).en === 'string' &&
          typeof (entry.name as Record<string, unknown>).fr === 'string'
        ? (entry.name as { en: string; fr: string })
        : null;
  if (name === null) {
    throw new BrandError('name: required, a text or { "en", "fr" }');
  }
  const font = entry.font ?? 'system';
  if (typeof font !== 'string' || !(font in FONTS)) {
    throw new BrandError(`font: one of ${Object.keys(FONTS).join(', ')}`);
  }
  const appearance = entry.appearance ?? 'device';
  if (appearance !== 'light' && appearance !== 'dark' && appearance !== 'device') {
    throw new BrandError('appearance: light, dark or device');
  }
  const radius = entry.radius ?? null;
  if (radius !== null && (typeof radius !== 'number' || !Number.isFinite(radius) || radius < 0 || radius > 2)) {
    throw new BrandError('radius: a number of rem from 0 to 2');
  }
  const primary = colour(entry.primary, 'primary');
  const primaryDark = colour(entry.primaryDark, 'primaryDark');

  if (primary !== null) {
    if (textOn(primary) === null) {
      throw new BrandError(`primary: no text colour reaches 4.5:1 on ${primary}; choose a darker or lighter colour`);
    }
    if (appearance !== 'dark' && contrast(primary, LIGHT_BACKGROUND) < 3) {
      throw new BrandError(`primary: ${primary} is too light to stand out on a white page (under 3:1)`);
    }
  }
  if (primaryDark !== null && appearance !== 'light' && contrast(primaryDark, DARK_BACKGROUND) < 3) {
    throw new BrandError(`primaryDark: ${primaryDark} is too dark to stand out in dark mode (under 3:1)`);
  }
  if (primaryDark !== null && textOn(primaryDark) === null) {
    throw new BrandError(`primaryDark: no text colour reaches 4.5:1 on ${primaryDark}`);
  }
  return { name, primary, primaryDark, font: font as Font, radius, appearance };
}

/** The theme variables a brand replaces; empty for Fieldkit's own brand. */
export function brandCss(brand: Brand): string {
  const root: string[] = [];
  const dark: string[] = [];
  if (brand.primary !== null) {
    const onDark = brand.primaryDark ?? forDark(brand.primary);
    root.push(`--primary: ${brand.primary}`, `--primary-foreground: ${textOn(brand.primary) ?? LIGHT_TEXT}`);
    root.push(`--ring: ${brand.primary}`, `--success: ${brand.primary}`);
    dark.push(`--primary: ${onDark}`, `--primary-foreground: ${textOn(onDark) ?? DARK_TEXT}`);
    dark.push(`--ring: ${onDark}`, `--success: ${onDark}`);
  }
  if (brand.font !== 'system') {
    root.push(`--font-sans: ${FONTS[brand.font]}`);
  }
  if (brand.radius !== null) {
    root.push(`--radius: ${String(brand.radius)}rem`);
  }
  // `html:root` and `html.dark` outrank the page's own `:root` and `.dark`, whatever the order.
  const rules = [];
  if (root.length > 0) {
    rules.push(`html:root {\n  ${root.join(';\n  ')};\n}`);
  }
  if (dark.length > 0) {
    rules.push(`html.dark {\n  ${dark.join(';\n  ')};\n}`);
  }
  return rules.length > 0 ? `${rules.join('\n')}\n` : '';
}
