// RouteRegistry (1C) — extension-contributed routes. W0.12 already made src/routes.tsx a plain
// array; this registry is the mechanism for a downstream extension to add to it without editing
// that file. Subscribable with cached snapshots for useSyncExternalStore.

import type { ReactElement } from 'react';
import { createSubscribable } from './createSubscribable';

export interface ExtensionRoute {
  path: string;
  element: ReactElement;
}

class RouteRegistryImpl {
  private routes: ExtensionRoute[] = [];
  private subscribable = createSubscribable<readonly ExtensionRoute[]>(() => [...this.routes]);

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  add(route: ExtensionRoute): () => void {
    const existingIndex = this.routes.findIndex((r) => r.path === route.path);
    if (existingIndex !== -1) {
      console.warn(`[RouteRegistry] Duplicate route path "${route.path}" — replacing previous registration.`);
      this.routes[existingIndex] = route;
    } else {
      this.routes.push(route);
    }
    this.subscribable.notify();

    return () => {
      const next = this.routes.filter((r) => r !== route);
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
