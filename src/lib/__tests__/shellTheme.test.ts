// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { SHELL_THEME_STYLE_ID, applyShellTheme, buildShellThemeCss } from '../shellTheme';

const styleEl = () => document.getElementById(SHELL_THEME_STYLE_ID);

afterEach(() => {
  styleEl()?.remove();
  delete document.documentElement.dataset.density;
});

describe('buildShellThemeCss', () => {
  it('returns an empty string when no tokens are overridden', () => {
    expect(buildShellThemeCss({})).toBe('');
    expect(buildShellThemeCss({ density: 'compact' })).toBe('');
  });

  it('writes cssVars to :root and darkCssVars to .dark, adding the -- prefix when missing', () => {
    const css = buildShellThemeCss({
      cssVars: { primary: '221 83% 53%', '--ring': '221 83% 53%' },
      darkCssVars: { primary: '217 91% 60%' },
    });
    expect(css).toBe(
      ':root {\n  --primary: 221 83% 53%;\n  --ring: 221 83% 53%;\n}\n.dark {\n  --primary: 217 91% 60%;\n}'
    );
  });

  it('maps fontFamily to --font-sans (no body rule) and radius to --radius over cssVars.radius', () => {
    const css = buildShellThemeCss({
      cssVars: { radius: '1rem' },
      fontFamily: '"IBM Plex Sans", system-ui',
      radius: '0.375rem',
    });
    expect(css).toContain('--font-sans: "IBM Plex Sans", system-ui;');
    expect(css).toContain('--radius: 0.375rem;');
    expect(css).not.toContain('1rem');
    expect(css).not.toContain('body');
  });
});

describe('applyShellTheme', () => {
  it('sets data-density="compact" and injects the style element; cleanup removes both', () => {
    const cleanup = applyShellTheme({ density: 'compact', cssVars: { primary: '1 2% 3%' } });
    expect(document.documentElement.dataset.density).toBe('compact');
    expect(styleEl()?.textContent).toContain('--primary: 1 2% 3%;');

    cleanup();
    expect(document.documentElement.dataset.density).toBeUndefined();
    expect(styleEl()).toBeNull();
  });

  it('removes data-density for comfortable density and for an undefined theme', () => {
    document.documentElement.dataset.density = 'compact';
    applyShellTheme({ density: 'comfortable' });
    expect(document.documentElement.dataset.density).toBeUndefined();

    document.documentElement.dataset.density = 'compact';
    applyShellTheme(undefined);
    expect(document.documentElement.dataset.density).toBeUndefined();
  });

  it('reuses the existing style element and removes it when the theme has no tokens', () => {
    applyShellTheme({ cssVars: { primary: '1 1% 1%' } });
    const first = styleEl();
    applyShellTheme({ cssVars: { primary: '2 2% 2%' } });
    expect(styleEl()).toBe(first);
    expect(document.querySelectorAll(`#${SHELL_THEME_STYLE_ID}`)).toHaveLength(1);
    expect(first?.textContent).toContain('2 2% 2%');

    applyShellTheme({ density: 'compact' });
    expect(styleEl()).toBeNull();
  });
});
