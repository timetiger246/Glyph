/**
 * Colours are stored either as palette tokens (which adapt to the theme) or
 * as literal CSS hex colours (e.g. colours preserved from pasted HTML).
 */

export type Theme = 'light' | 'dark';

export const PALETTE = {
  ink: { light: '#1d1d22', dark: '#e6e6ea', label: 'Ink' },
  slate: { light: '#7b8089', dark: '#9a9fa8', label: 'Slate' },
  red: { light: '#d9363e', dark: '#ff6e6e', label: 'Red' },
  orange: { light: '#df6a12', dark: '#ff9a4a', label: 'Orange' },
  amber: { light: '#c28a00', dark: '#f5c242', label: 'Amber' },
  green: { light: '#2b8a3e', dark: '#5fd17a', label: 'Green' },
  teal: { light: '#0d8a7e', dark: '#3fcfb9', label: 'Teal' },
  blue: { light: '#2563c9', dark: '#6aa8ff', label: 'Blue' },
  violet: { light: '#6a4bd8', dark: '#a48bff', label: 'Violet' },
  rose: { light: '#c0306b', dark: '#f27aa8', label: 'Rose' },
} as const;

export type PaletteToken = keyof typeof PALETTE;
export const PALETTE_TOKENS = Object.keys(PALETTE) as PaletteToken[];

export function isToken(c: string): c is PaletteToken {
  return Object.prototype.hasOwnProperty.call(PALETTE, c);
}

/** Resolves a stored colour to a concrete CSS colour for the given theme. */
export function resolveColor(c: string | null | undefined, theme: Theme): string {
  if (!c) return PALETTE.ink[theme];
  if (isToken(c)) return PALETTE[c][theme];
  return c;
}

/** CSS value usable in the DOM: tokens become variables so a theme switch needs no re-render. */
export function cssColor(c: string | null | undefined): string {
  if (!c) return 'var(--c-ink)';
  if (isToken(c)) return `var(--c-${c})`;
  return c;
}

export function paletteCssVars(theme: Theme): string {
  return PALETTE_TOKENS.map((t) => `--c-${t}:${PALETTE[t][theme]};`).join('');
}

/** Parses rgb()/rgba()/#hex/named-basic colours into [r,g,b,a]. Returns null when unknown. */
export function parseCssColor(input: string): [number, number, number, number] | null {
  const s = input.trim().toLowerCase();
  const named: Record<string, string> = {
    black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff',
    gray: '#808080', grey: '#808080', navy: '#000080', maroon: '#800000', purple: '#800080',
    teal: '#008080', olive: '#808000', orange: '#ffa500', silver: '#c0c0c0',
  };
  if (named[s]) return parseCssColor(named[s]);
  if (s === 'transparent') return [0, 0, 0, 0];
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const num = (p: string, max: number) => (p.endsWith('%') ? (parseFloat(p) / 100) * max : parseFloat(p));
    const a = parts[3] !== undefined ? num(parts[3], 1) : 1;
    const out: [number, number, number, number] = [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255), a];
    return out.some((v) => Number.isNaN(v)) ? null : out;
  }
  return null;
}

export function toHex([r, g, b]: [number, number, number, number] | number[]): string {
  const h = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * True for colours that carry meaning (red, blue...) as opposed to body-text
 * greys/blacks/whites, which must not be imported or text becomes invisible
 * in the other theme.
 */
export function isMeaningfulColor(rgba: [number, number, number, number]): boolean {
  const [r, g, b, a] = rgba;
  if (a < 0.5) return false;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  return chroma >= 48;
}
