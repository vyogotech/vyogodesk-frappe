// ListRegistry (1C) — the DATA layer for list row actions and bulk actions.
// Subscribable with cached per-key array references so useSyncExternalStore gets
// referentially stable snapshots between mutations.

import { createSubscribable } from './createSubscribable';

export interface ListBulkAction {
  label: string;
  onClick: (names: string[]) => void;
  condition?: (names: string[]) => boolean;
}

export interface ListRowAction {
  label: string;
  onClick: (name: string) => void;
}

const EMPTY_BULK_ACTIONS: readonly ListBulkAction[] = Object.freeze([]);
const EMPTY_ROW_ACTIONS: readonly ListRowAction[] = Object.freeze([]);

class ListRegistryImpl {
  private bulkActions = new Map<string, readonly ListBulkAction[]>();
  private rowActions = new Map<string, readonly ListRowAction[]>();
  private subscribable = createSubscribable();

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  addBulkAction(doctype: string, action: ListBulkAction): () => void {
    const existing = this.bulkActions.get(doctype) ?? EMPTY_BULK_ACTIONS;
    this.bulkActions.set(doctype, [...existing, action]);
    this.subscribable.notify();

    return () => {
      const current = this.bulkActions.get(doctype);
      if (!current) return;
      const next = current.filter((a) => a !== action);
      if (next.length !== current.length) {
        if (next.length === 0) this.bulkActions.delete(doctype);
        else this.bulkActions.set(doctype, next);
        this.subscribable.notify();
      }
    };
  }

  getBulkActions(doctype: string): readonly ListBulkAction[] {
    return this.bulkActions.get(doctype) ?? EMPTY_BULK_ACTIONS;
  }

  addRowAction(doctype: string, action: ListRowAction): () => void {
    const existing = this.rowActions.get(doctype) ?? EMPTY_ROW_ACTIONS;
    this.rowActions.set(doctype, [...existing, action]);
    this.subscribable.notify();

    return () => {
      const current = this.rowActions.get(doctype);
      if (!current) return;
      const next = current.filter((a) => a !== action);
      if (next.length !== current.length) {
        if (next.length === 0) this.rowActions.delete(doctype);
        else this.rowActions.set(doctype, next);
        this.subscribable.notify();
      }
    };
  }

  getRowActions(doctype: string): readonly ListRowAction[] {
    return this.rowActions.get(doctype) ?? EMPTY_ROW_ACTIONS;
  }

  clear(): void {
    this.bulkActions.clear();
    this.rowActions.clear();
    this.subscribable.notify();
  }
}

export const ListRegistry = new ListRegistryImpl();
