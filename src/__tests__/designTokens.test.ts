// @vitest-environment jsdom
/**
 * Parse tests for the design-token contract: every token in docs/theming.md is declared in
 * index.css (light + dark), the compact density block exists, the theme presets only touch
 * declared tokens, and the Tailwind preset exposes the token utilities.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { frappeTailwindPreset } from '../../tailwind.preset.js';

// Read from disk: Vitest stubs CSS imports (including `?raw`) to empty strings.
const readSrc = (rel: string) => readFileSync(resolve(import.meta.dirname, '..', rel), 'utf8');
const indexCss = readSrc('index.css');
const blueCss = readSrc('themes/blue.css');
const compactCss = readSrc('themes/compact.css');

const STATUS_TOKENS = [
  'success',
  'success-foreground',
  'warning',
  'warning-foreground',
  'info',
  'info-foreground',
];
const INDICATOR_TOKENS = ['red', 'orange', 'yellow', 'green', 'blue', 'cyan', 'purple', 'pink', 'gray'].map(
  (c) => `indicator-${c}`
);
const COLOUR_TOKENS = [...STATUS_TOKENS, ...INDICATOR_TOKENS];
const DENSITY_TOKENS = ['control-height', 'table-cell-py', 'section-gap'];

/** Body of the first `selector { … }` block (blocks here contain no nested braces). */
function blockBody(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} block`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

function declaredVars(body: string): Set<string> {
  return new Set([...body.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]));
}

describe('index.css design tokens', () => {
  const root = declaredVars(blockBody(indexCss, ':root'));
  const dark = declaredVars(blockBody(indexCss, '.dark'));
  const compact = declaredVars(blockBody(indexCss, '[data-density="compact"]'));

  it.each(COLOUR_TOKENS)('declares --%s in both :root and .dark', (token) => {
    expect(root.has(token)).toBe(true);
    expect(dark.has(token)).toBe(true);
  });

  it.each(DENSITY_TOKENS)('declares --%s in :root and the compact density block', (token) => {
    expect(root.has(token)).toBe(true);
    expect(compact.has(token)).toBe(true);
  });

  it('declares the --font-sans stack', () => {
    expect(blockBody(indexCss, ':root')).toMatch(/--font-sans:\s*Inter,/);
  });
});

describe('theme presets', () => {
  const known = new Set([
    ...declaredVars(blockBody(indexCss, ':root')),
    ...declaredVars(blockBody(indexCss, '.dark')),
  ]);

  it.each([
    ['blue.css', blueCss],
    ['compact.css', compactCss],
  ])('%s only overrides declared tokens', (_name, css) => {
    const vars = declaredVars(css);
    expect(vars.size).toBeGreaterThan(0);
    for (const v of vars) expect(known.has(v), `--${v}`).toBe(true);
  });

  it('blue.css themes primary in light and dark', () => {
    expect(declaredVars(blockBody(blueCss, ':root')).has('primary')).toBe(true);
    expect(declaredVars(blockBody(blueCss, '.dark')).has('primary')).toBe(true);
  });
});

describe('Tailwind preset token utilities', () => {
  const extend = frappeTailwindPreset.theme?.extend;

  it('maps status tones and the indicator palette to CSS variables', () => {
    expect(extend).toMatchObject({
      colors: {
        success: { DEFAULT: 'hsl(var(--success))', foreground: 'hsl(var(--success-foreground))' },
        warning: { DEFAULT: 'hsl(var(--warning))', foreground: 'hsl(var(--warning-foreground))' },
        info: { DEFAULT: 'hsl(var(--info))', foreground: 'hsl(var(--info-foreground))' },
        indicator: Object.fromEntries(
          INDICATOR_TOKENS.map((t) => [t.replace('indicator-', ''), `hsl(var(--${t}))`])
        ),
      },
    });
  });

  it('exposes density and font utilities', () => {
    expect(extend).toMatchObject({
      height: { control: 'var(--control-height)' },
      spacing: { cell: 'var(--table-cell-py)' },
      gap: { section: 'var(--section-gap)' },
      fontFamily: { sans: ['var(--font-sans)'] },
    });
  });
});
