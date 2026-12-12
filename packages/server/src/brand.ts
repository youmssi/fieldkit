/**
 * An organisation's brand on Fieldkit's own theme (ADR-011): its name, logo, main colour, font,
 * corner radius and appearance. The server turns it into the theme's CSS variables (`/brand.css`),
 * so a brand needs no build, and refuses a main colour people could not read.
 */

import {
  contrast,
  DARK_BACKGROUND,
  DARK_TEXT,
  forDark,
  LIGHT_BACKGROUND,
  LIGHT_TEXT,
  textOn,
} from '@donka/fieldkit-core';

export { contrast, forDark, textOn };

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

const HEX = /^#[0-9a-f]{6}$/i;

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

/** The largest logo an organisation may set. */
export const LOGO_MAX_BYTES = 512 * 1024;

/** The image types a logo may have. */
export const LOGO_TYPES = ['image/svg+xml', 'image/png', 'image/webp', 'image/jpeg'] as const;

/** Reads a logo sent as a `data:` URL (base64), refusing another type or a file over 512 KB. */
export function readLogo(value: unknown): { body: Uint8Array; type: string } {
  const match = typeof value === 'string' ? /^data:([a-z+/]+);base64,([A-Za-z0-9+/=]+)$/.exec(value) : null;
  const type = match?.[1] ?? '';
  if (match === null || !(LOGO_TYPES as readonly string[]).includes(type)) {
    throw new BrandError('logo: an SVG, PNG, WebP or JPEG image');
  }
  const body = new Uint8Array(Buffer.from(match[2] ?? '', 'base64'));
  if (body.byteLength === 0 || body.byteLength > LOGO_MAX_BYTES) {
    throw new BrandError('logo: at most 512 KB');
  }
  return { body, type };
}

/** Where the theme variables go: the whole page, or a preview inside it. */
export interface BrandScope {
  light: string;
  dark: string;
}

// `html:root` and `html.dark` outrank the page's own `:root` and `.dark`, whatever the order.
const PAGE: BrandScope = { light: 'html:root', dark: 'html.dark' };

/** A preview of a brand on the owner's page: `[data-brand-preview]`, with `dark` for the dark one. */
export const PREVIEW: BrandScope = { light: 'html [data-brand-preview]', dark: 'html .dark[data-brand-preview]' };

/** The theme variables a brand replaces; empty for Fieldkit's own brand. */
export function brandCss(brand: Brand, scope: BrandScope = PAGE): string {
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
  const rules = [];
  if (root.length > 0) {
    rules.push(`${scope.light} {\n  ${root.join(';\n  ')};\n}`);
  }
  if (dark.length > 0) {
    rules.push(`${scope.dark} {\n  ${dark.join(';\n  ')};\n}`);
  }
  return rules.length > 0 ? `${rules.join('\n')}\n` : '';
}
