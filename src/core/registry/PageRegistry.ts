// PageRegistry — page-level overrides for built-in app views and named Frappe Page routes.
//
// Two override surfaces share one registry:
//   1. Named Frappe Pages (`/page/:pageName`, sidebar/workspace `link_type: "Page"`):
//      resolution follows `register(pageName) -> registerDefault() -> unavailable fallback`.
//   2. Built-in Desk pages (`desktop`, `my-day`, `dashboard`, `workspace`, `files`, `not-found`):
//      `registerBuiltIn(pageId, Component)` replaces a built-in page with full error-boundary
//      attribution without route-order workarounds.

import type { ComponentType } from 'react';
import { createSubscribable } from './createSubscribable';

export type BuiltInPageId =
  | 'desktop'
  | 'my-day'
  | 'dashboard'
  | 'workspace'
  | 'files'
  | 'not-found';

export interface PageOverrideProps {
  /** Decoded Frappe Page name on `/page/:pageName`, or active slug param for built-in pages. */
  pageName?: string;
  /** Route parameters matched by React Router (for example `dashboardName`, `workspaceName`). */
  params: Readonly<Record<string, string | undefined>>;
}

export type PageComponent = ComponentType<PageOverrideProps>;

export interface RegisteredPageComponent {
  component: PageComponent;
  extensionName: string;
}

const ANONYMOUS = 'unknown extension';

function normalizeKey(name: string): string {
  return name.trim().toLowerCase();
}

class PageRegistryImpl {
  private pagesByName = new Map<string, RegisteredPageComponent>();
  private pagesByNormalizedName = new Map<string, RegisteredPageComponent>();
  private defaultPage: RegisteredPageComponent | null = null;
  private builtInPages = new Map<BuiltInPageId, RegisteredPageComponent>();
  private subscribable = createSubscribable();

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  /** Register a component for a named Frappe Page (`/page/:pageName`). */
  register(pageName: string, component: PageComponent, extensionName?: string): () => void {
    const key = pageName.trim();
    const normalized = normalizeKey(key);
    const entry: RegisteredPageComponent = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.pagesByName.set(key, entry);
    this.pagesByNormalizedName.set(normalized, entry);
    this.subscribable.notify();

    return () => {
      if (this.pagesByName.get(key) === entry) {
        this.pagesByName.delete(key);
        if (this.pagesByNormalizedName.get(normalized) === entry) {
          this.pagesByNormalizedName.delete(normalized);
        }
        this.subscribable.notify();
      }
    };
  }

  /** Register a fallback component for any `/page/:pageName` without an explicit registration. */
  registerDefault(component: PageComponent, extensionName?: string): () => void {
    const entry: RegisteredPageComponent = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.defaultPage = entry;
    this.subscribable.notify();

    return () => {
      if (this.defaultPage === entry) {
        this.defaultPage = null;
        this.subscribable.notify();
      }
    };
  }

  /** Replace a built-in application page (`desktop`, `my-day`, `dashboard`, `workspace`, `files`, `not-found`). */
  registerBuiltIn(
    pageId: BuiltInPageId,
    component: PageComponent,
    extensionName?: string
  ): () => void {
    const entry: RegisteredPageComponent = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.builtInPages.set(pageId, entry);
    this.subscribable.notify();

    return () => {
      if (this.builtInPages.get(pageId) === entry) {
        this.builtInPages.delete(pageId);
        this.subscribable.notify();
      }
    };
  }

  /** Resolve a Frappe Page override: exact name -> case-insensitive match -> default -> null. */
  get(pageName: string): RegisteredPageComponent | null {
    const key = pageName.trim();
    if (!key) return this.defaultPage;
    return (
      this.pagesByName.get(key) ??
      this.pagesByNormalizedName.get(normalizeKey(key)) ??
      this.defaultPage
    );
  }

  /** True when `/page/<pageName>` can be rendered (explicit registration or default page handler). */
  has(pageName: string): boolean {
    return this.get(pageName) !== null;
  }

  /** Resolve a built-in page override, or null to render the default view. */
  getBuiltIn(pageId: BuiltInPageId): RegisteredPageComponent | null {
    return this.builtInPages.get(pageId) ?? null;
  }

  getRegisteredPages(): string[] {
    return Array.from(this.pagesByName.keys());
  }

  getRegisteredBuiltIns(): BuiltInPageId[] {
    return Array.from(this.builtInPages.keys());
  }

  clear(): void {
    this.pagesByName.clear();
    this.pagesByNormalizedName.clear();
    this.defaultPage = null;
    this.builtInPages.clear();
    this.subscribable.notify();
  }
}

export const PageRegistry = new PageRegistryImpl();
