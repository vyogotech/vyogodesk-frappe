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

class RouteRegistryImpl {
  private routes: ExtensionRoute[] = [];
  private subscribable = createSubscribable<readonly ExtensionRoute[]>(() => [...this.routes]);

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  add(route: ExtensionRoute, extensionName?: string): () => void {
    const entry: ExtensionRoute =
      extensionName && !route.extensionName ? { ...route, extensionName } : route;
    const existingIndex = this.routes.findIndex((r) => r.path === entry.path);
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
