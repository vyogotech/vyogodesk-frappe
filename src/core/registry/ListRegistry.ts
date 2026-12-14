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

export interface ListToolbarButton {
  label: string;
  group?: string;
  onClick: () => void;
}

const EMPTY_BULK_ACTIONS: readonly ListBulkAction[] = Object.freeze([]);
const EMPTY_ROW_ACTIONS: readonly ListRowAction[] = Object.freeze([]);
const EMPTY_TOOLBAR_BUTTONS: readonly ListToolbarButton[] = Object.freeze([]);

class ListRegistryImpl {
  private bulkActions = new Map<string, readonly ListBulkAction[]>();
  private rowActions = new Map<string, readonly ListRowAction[]>();
  private toolbarButtons = new Map<string, readonly ListToolbarButton[]>();
  private visibleColumns = new Map<string, readonly string[]>();
  private subscribable = createSubscribable();

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  addBulkAction(doctype: string, action: ListBulkAction): () => void {
    const existing = this.bulkActions.get(doctype) ?? EMPTY_BULK_ACTIONS;
    const dupIdx = existing.findIndex((a) => a.label === action.label);
    const nextActions =
      dupIdx >= 0
        ? [...existing.slice(0, dupIdx), action, ...existing.slice(dupIdx + 1)]
        : [...existing, action];
    this.bulkActions.set(doctype, nextActions);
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
    const dupIdx = existing.findIndex((a) => a.label === action.label);
    const nextActions =
      dupIdx >= 0
        ? [...existing.slice(0, dupIdx), action, ...existing.slice(dupIdx + 1)]
        : [...existing, action];
    this.rowActions.set(doctype, nextActions);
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

  addToolbarButton(doctype: string, button: ListToolbarButton): () => void {
    const existing = this.toolbarButtons.get(doctype) ?? EMPTY_TOOLBAR_BUTTONS;
    const dupIdx = existing.findIndex(
      (b) => b.label === button.label && (b.group ?? '') === (button.group ?? '')
    );
    const nextButtons =
      dupIdx >= 0
        ? [...existing.slice(0, dupIdx), button, ...existing.slice(dupIdx + 1)]
        : [...existing, button];
    this.toolbarButtons.set(doctype, nextButtons);
    this.subscribable.notify();

    return () => {
      const current = this.toolbarButtons.get(doctype);
      if (!current) return;
      const next = current.filter((b) => b !== button);
      if (next.length !== current.length) {
        if (next.length === 0) this.toolbarButtons.delete(doctype);
        else this.toolbarButtons.set(doctype, next);
        this.subscribable.notify();
      }
    };
  }

  getToolbarButtons(doctype: string): readonly ListToolbarButton[] {
    return this.toolbarButtons.get(doctype) ?? EMPTY_TOOLBAR_BUTTONS;
  }

  /** Declare an explicit allowlist (and order) of columns to display and fetch on `SmartList`. */
  setVisibleColumns(doctype: string, columns: readonly string[]): () => void {
    const frozen = Object.freeze([...columns]);
    this.visibleColumns.set(doctype, frozen);
    this.subscribable.notify();
    return () => {
      if (this.visibleColumns.get(doctype) === frozen) {
        this.visibleColumns.delete(doctype);
        this.subscribable.notify();
      }
    };
  }

  getVisibleColumns(doctype: string): readonly string[] | null {
    return this.visibleColumns.get(doctype) ?? null;
  }

  clear(): void {
    this.bulkActions.clear();
    this.rowActions.clear();
    this.toolbarButtons.clear();
    this.visibleColumns.clear();
    this.subscribable.notify();
  }
}

export const ListRegistry = new ListRegistryImpl();
