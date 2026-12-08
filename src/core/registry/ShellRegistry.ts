/**
 * ShellRegistry — singleton registry controlling app-shell branding, layout flags,
 * custom login component, header/user menu slots, and CSS theme overrides.
 *
 * Security boundary: only bundled extensions (installed with `allowShell: true`)
 * may mutate this registry via `host.shell.configure()`. Runtime extensions
 * discovered from Frappe apps have `host.shell.configure()` gated to a warning no-op.
 */

import type { ComponentType, ReactNode } from 'react';
import { createSubscribable } from './createSubscribable';

export const DEFAULT_BRAND_NAME = 'Vyogo Desk for Frappe';

export interface ShellBrand {
  name: string;
  subtitle?: string;
  logo?: ReactNode;
}

export interface ShellUserMenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  destructive?: boolean;
}

/** Control/table density, applied as `<html data-density>`. See docs/theming.md. */
export type ShellDensity = 'comfortable' | 'compact';

/** Placement mode for the built-in AI assistant bar/panel. */
export type AiAssistantMode = 'hidden' | 'panel' | 'sidebar' | 'floating';

/** Design-token overrides applied at runtime. See docs/theming.md for the token reference. */
export interface ShellTheme {
  /** Light-mode token overrides, e.g. `{ primary: '221 83% 53%' }` (leading `--` optional). */
  cssVars?: Record<string, string>;
  /** `.dark` token overrides. */
  darkCssVars?: Record<string, string>;
  /** CSS font stack; written to `--font-sans`. */
  fontFamily?: string;
  /** `compact` sets `<html data-density="compact">`; `comfortable` (default) removes it. */
  density?: ShellDensity;
  /** Shorthand for `cssVars.radius` (wins over it when both are set). */
  radius?: string;
}

export interface ShellConfig {
  brand?: ShellBrand;
  homeRoute?: string;
  rail?: 'workspaces' | 'hidden';
  /** `false` disables the AI assistant completely; a mode string sets its default placement (default `'hidden'`). */
  aiChatBar?: boolean | AiAssistantMode;
  showWorkspaceExtras?: boolean;
  LoginComponent?: ComponentType;
  headerActions?: ReactNode[];
  userMenuItems?: ShellUserMenuItem[];
  theme?: ShellTheme;
  /** Enable the headless Desk Script Runtime (`app_include_js`, `__js`, `__list_js`, `__calendar_js`). Defaults to `true`. */
  deskRuntime?: boolean;
}

function mergeBrand(current: ShellBrand | undefined, patch: ShellBrand | undefined): ShellBrand | undefined {
  if (!patch) return current;
  return current ? { ...current, ...patch } : { ...patch };
}

function mergeTheme(current: ShellTheme | undefined, patch: ShellTheme | undefined): ShellTheme | undefined {
  if (!patch) return current;
  const cssVars =
    current?.cssVars || patch.cssVars
      ? { ...current?.cssVars, ...patch.cssVars }
      : undefined;
  const darkCssVars =
    current?.darkCssVars || patch.darkCssVars
      ? { ...current?.darkCssVars, ...patch.darkCssVars }
      : undefined;

  return {
    ...current,
    ...patch,
    ...(cssVars !== undefined ? { cssVars } : {}),
    ...(darkCssVars !== undefined ? { darkCssVars } : {}),
  };
}

class ShellRegistryImpl {
  private config: ShellConfig = {};
  private subscribable = createSubscribable<Readonly<ShellConfig>>(() => ({ ...this.config }));

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  /** Merge a partial shell configuration patch and notify subscribers. */
  configure(patch: Partial<ShellConfig>): void {
    const brand = mergeBrand(this.config.brand, patch.brand);
    const theme = mergeTheme(this.config.theme, patch.theme);

    this.config = {
      ...this.config,
      ...patch,
      ...(brand !== undefined ? { brand } : {}),
      ...(theme !== undefined ? { theme } : {}),
    };
    this.subscribable.notify();
  }

  /** Return the current read-only shell configuration snapshot. */
  getConfig(): Readonly<ShellConfig> {
    return this.subscribable.getSnapshot();
  }

  /** Reset all shell configuration back to defaults (primarily for tests). */
  clear(): void {
    this.config = {};
    this.subscribable.notify();
  }
}

export const ShellRegistry = new ShellRegistryImpl();
