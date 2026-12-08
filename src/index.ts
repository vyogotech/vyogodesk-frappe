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

export { FrappeApp, bootstrapFrappeApp, type BootstrapOptions };
export type { DefinedExtension, ExtensionHost, RuntimeConfig };
