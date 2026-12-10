/**
 * Colours that stay readable on Fieldkit's backgrounds: WCAG contrast, the text that reads on a
 * main colour, and its variant for dark mode. The organisation's brand and a form's own colour
 * (DNK-97) both use them.
 */
/** Fieldkit's backgrounds, light and dark (Mist), that a main colour must stand out from. */
export const LIGHT_BACKGROUND = '#ffffff';
export const DARK_BACKGROUND = '#0d1113';
export const LIGHT_TEXT = '#ffffff';
export const DARK_TEXT = '#0d1113';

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

/** The theme variables a main colour sets, in light and in dark mode, as a style sheet. */
export function colourCss(primary: string): string {
  const onDark = forDark(primary);
  const light = [
    `--primary: ${primary}`,
    `--primary-foreground: ${textOn(primary) ?? LIGHT_TEXT}`,
    `--ring: ${primary}`,
  ];
  const dark = [`--primary: ${onDark}`, `--primary-foreground: ${textOn(onDark) ?? DARK_TEXT}`, `--ring: ${onDark}`];
  return `html:root {\n  ${light.join(';\n  ')};\n}\nhtml.dark {\n  ${dark.join(';\n  ')};\n}\n`;
}
