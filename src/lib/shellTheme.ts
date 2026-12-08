/**
 * Runtime application of `ShellTheme` (from `host.shell.configure({ theme })`) to the document:
 * token overrides go into one `<style>` element, density into `<html data-density>`.
 */

import type { ShellTheme } from '../core/registry/ShellRegistry';

/** Id of the injected `<style>` element holding shell theme overrides. */
export const SHELL_THEME_STYLE_ID = 'frappe-shell-theme';

function toDeclarations(vars: Record<string, string>): string[] {
  return Object.entries(vars).map(([key, val]) => {
    const name = key.startsWith('--') ? key : `--${key}`;
    return `  ${name}: ${val};`;
  });
}

function block(selector: string, vars: Record<string, string>): string | null {
  const decls = toDeclarations(vars);
  return decls.length > 0 ? `${selector} {\n${decls.join('\n')}\n}` : null;
}

/**
 * Build the CSS for a theme's token overrides (`:root` + `.dark`). Returns `''` when the theme
 * overrides no tokens. `fontFamily` → `--font-sans`; `radius` → `--radius`.
 */
export function buildShellThemeCss(theme: ShellTheme): string {
  const rootVars: Record<string, string> = { ...theme.cssVars };
  if (theme.fontFamily) rootVars['--font-sans'] = theme.fontFamily;
  if (theme.radius) {
    delete rootVars.radius;
    rootVars['--radius'] = theme.radius;
  }

  return [block(':root', rootVars), block('.dark', theme.darkCssVars ?? {})]
    .filter((b): b is string => b !== null)
    .join('\n');
}

/**
 * Apply a theme to `doc`, replacing any previous application. Returns a cleanup that removes the
 * injected style and `data-density`, so effects can re-apply on change.
 */
export function applyShellTheme(theme: ShellTheme | undefined, doc: Document = document): () => void {
  const root = doc.documentElement;
  const existing = doc.getElementById(SHELL_THEME_STYLE_ID);

  if (theme?.density === 'compact') {
    root.dataset.density = 'compact';
  } else {
    delete root.dataset.density;
  }

  const css = theme ? buildShellThemeCss(theme) : '';
  let styleEl: HTMLStyleElement | null = null;
  if (css) {
    styleEl = existing instanceof HTMLStyleElement ? existing : doc.createElement('style');
    styleEl.id = SHELL_THEME_STYLE_ID;
    styleEl.textContent = css;
    if (!styleEl.parentNode) doc.head.appendChild(styleEl);
  } else {
    existing?.remove();
  }

  return () => {
    styleEl?.remove();
    delete root.dataset.density;
  };
}
