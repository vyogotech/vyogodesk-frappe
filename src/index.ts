import { StrictMode, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import FrappeApp, { bootstrapFrappeApp, type BootstrapOptions } from './App';
import type { RuntimeConfig } from './lib/api/config';
import type { DefinedExtension, ExtensionHost } from './sdk';

export interface CreateFrappeAppOptions {
  /** Bundled first-party extensions installed with `allowShell: true` before rendering. */
  extensions?: readonly DefinedExtension[];
  /** Runtime backend configuration overrides applied before loading `/config.json`. */
  config?: Partial<Pick<RuntimeConfig, 'backendUrl' | 'lockBackendUrl'>>;
  /** DOM element to mount into; defaults to `document.getElementById('root')`. */
  rootElement?: HTMLElement | null;
}

const rootsByElement = new WeakMap<HTMLElement, Root>();

/**
 * Bootstrap runtime configuration, core registries, and bundled extensions,
 * then mount `<FrappeApp />` into `options.rootElement` (or `#root`).
 */
export async function createFrappeApp(options: CreateFrappeAppOptions = {}): Promise<void> {
  await bootstrapFrappeApp({
    extensions: options.extensions,
    config: options.config,
  });

  const target = options.rootElement ?? document.getElementById('root');
  if (!target) {
    throw new Error('createFrappeApp: target root element not found.');
  }

  let root = rootsByElement.get(target);
  if (!root) {
    root = createRoot(target);
    rootsByElement.set(target, root);
  }

  root.render(
    createElement(StrictMode, null, createElement(FrappeApp))
  );
}

/** Unmounts a mounted `<FrappeApp />` React root (useful for test cleanup or embedded hosts). */
export function unmountFrappeApp(rootElement?: HTMLElement | null): void {
  const target = rootElement ?? (typeof document !== 'undefined' ? document.getElementById('root') : null);
  if (!target) return;
  const root = rootsByElement.get(target);
  if (root) {
    root.unmount();
    rootsByElement.delete(target);
  }
}

export { FrappeApp, bootstrapFrappeApp, type BootstrapOptions };
export type { DefinedExtension, ExtensionHost, RuntimeConfig };
