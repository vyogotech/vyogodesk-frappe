// RouteRegistry (1C) — extension-contributed routes. W0.12 already made src/routes.tsx a plain
// array; this registry is the mechanism for a downstream extension to add to it without editing
// that file. Subscribable with cached snapshots for useSyncExternalStore.

import type { ReactElement } from 'react';
import { createSubscribable } from './createSubscribable';

export interface ExtensionRoute {
  path: string;
  element: ReactElement;
  /** Optional extension identifier used by ExtensionErrorBoundary when rendering this route. */
  extensionName?: string;
}

/**
 * Normalizes a React Router path for duplicate / override comparison
 * (`'files'`, `'/files/'`, and `'/FILES'` all normalize to `'/files'`).
 */
export function normalizeRoutePath(path: string | undefined): string {
  const trimmed = (path ?? '').trim();
  if (!trimmed || trimmed === '*' || trimmed === '/') return trimmed;
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeadingSlash.replace(/\/+$/, '').toLowerCase();
}

class RouteRegistryImpl {
  private routes: ExtensionRoute[] = [];
  private subscribable = createSubscribable<readonly ExtensionRoute[]>(() => [...this.routes]);

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  add(route: ExtensionRoute, extensionName?: string): () => void {
    const entry: ExtensionRoute =
      extensionName && !route.extensionName ? { ...route, extensionName } : route;
    const targetPath = normalizeRoutePath(entry.path);
    const existingIndex = this.routes.findIndex((r) => normalizeRoutePath(r.path) === targetPath);
    if (existingIndex !== -1) {
      console.warn(`[RouteRegistry] Duplicate route path "${entry.path}" — replacing previous registration.`);
      this.routes[existingIndex] = entry;
    } else {
      this.routes.push(entry);
    }
    this.subscribable.notify();

    return () => {
      const next = this.routes.filter((r) => r !== entry);
      if (next.length !== this.routes.length) {
        this.routes = next;
        this.subscribable.notify();
      }
    };
  }

  getRoutes(): ExtensionRoute[] {
    return [...this.routes];
  }

  clear(): void {
    this.routes = [];
    this.subscribable.notify();
  }
}

export const RouteRegistry = new RouteRegistryImpl();
