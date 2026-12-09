/**
 * Generic bridge for Frappe Desk `frappe.ui.form.MultiSelectDialog`, powering
 * `erpnext.utils.map_current_doc` ("Get Items From -> Purchase Order / Purchase Receipt /
 * Sales Order / Delivery Note / Quotation / Material Request / etc.") across ERPNext,
 * HRMS, and custom Frappe apps.
 */

import { createSubscribable } from '../../core/registry/createSubscribable';
import type { DeskDialogFieldDef } from './dialogBridge';

export interface DeskMultiSelectDialogOptions {
  doctype: string;
  target?: unknown;
  date_field?: string;
  setters?: Record<string, unknown>;
  read_only_setters?: string[];
  data_fields?: DeskDialogFieldDef[];
  get_query?: () => { filters?: unknown; query?: string } | undefined;
  add_filters_group?: boolean | 0 | 1;
  allow_child_item_selection?: boolean | 0 | 1;
  child_fieldname?: string;
  child_columns?: string[];
  columns?: string[];
  size?: 'small' | 'large' | 'extra-large';
  primary_action_label?: string;
  action?: (selections: string[], args?: Record<string, unknown>) => void | Promise<void>;
}

export interface DeskMultiSelectDialogSnapshot {
  id: string;
  options: DeskMultiSelectDialogOptions;
  open: boolean;
}

export interface DeskMultiSelectDialogInstance {
  id: string;
  doctype: string;
  options: DeskMultiSelectDialogOptions;
  dialog: {
    show: () => void;
    hide: () => void;
    get_values: () => Record<string, unknown>;
    set_value: (fieldname: string, value: unknown) => Promise<void>;
    fields_dict: Record<string, unknown>;
  };
  get_checked_values: () => string[];
  clear_checked_values: () => void;
  setSelectedNames: (names: string[]) => void;
  setDataValues: (values: Record<string, unknown>) => void;
}

interface InternalMultiSelectRecord {
  snapshot: DeskMultiSelectDialogSnapshot;
  instance: DeskMultiSelectDialogInstance;
  selectedNames: string[];
  dataValues: Record<string, unknown>;
}

const multiSelectSubscribable = createSubscribable();
const activeMultiSelects = new Map<string, InternalMultiSelectRecord>();
let multiSelectSeq = 0;
let cachedMultiSelectSnapshots: DeskMultiSelectDialogSnapshot[] = [];

function rebuildMultiSelectSnapshots(): void {
  cachedMultiSelectSnapshots = Array.from(activeMultiSelects.values())
    .filter((entry) => entry.snapshot.open)
    .map((entry) => ({ ...entry.snapshot }));
  multiSelectSubscribable.notify();
}

export const deskMultiSelectStore = {
  subscribe: multiSelectSubscribable.subscribe,
  getSnapshot: (): DeskMultiSelectDialogSnapshot[] => cachedMultiSelectSnapshots,
  updateSelection(id: string, selectedNames: string[]): void {
    const rec = activeMultiSelects.get(id);
    if (!rec) return;
    rec.selectedNames = [...selectedNames];
  },
  updateDataValues(id: string, values: Record<string, unknown>): void {
    const rec = activeMultiSelects.get(id);
    if (!rec) return;
    rec.dataValues = { ...values };
  },
  submit(id: string, selections: string[], args?: Record<string, unknown>): void {
    const rec = activeMultiSelects.get(id);
    if (!rec) return;
    rec.selectedNames = [...selections];
    if (typeof rec.snapshot.options.action === 'function') {
      void rec.snapshot.options.action(selections, args);
    } else {
      rec.instance.dialog.hide();
    }
  },
  dismiss(id: string): void {
    const rec = activeMultiSelects.get(id);
    if (!rec) return;
    rec.instance.dialog.hide();
  },
  resetAll(): void {
    activeMultiSelects.clear();
    rebuildMultiSelectSnapshots();
  },
};

export function createDeskMultiSelectDialog(
  opts: DeskMultiSelectDialogOptions,
): DeskMultiSelectDialogInstance {
  multiSelectSeq += 1;
  const id = `desk-multiselect-${multiSelectSeq}`;

  const initialDataValues: Record<string, unknown> = {};
  for (const df of opts.data_fields ?? []) {
    if (df.fieldname && df.default !== undefined) {
      initialDataValues[df.fieldname] = df.default;
    }
  }

  const snapshot: DeskMultiSelectDialogSnapshot = {
    id,
    options: { ...opts },
    open: true,
  };

  const rec: InternalMultiSelectRecord = {
    snapshot,
    instance: null as unknown as DeskMultiSelectDialogInstance,
    selectedNames: [],
    dataValues: initialDataValues,
  };

  const instance: DeskMultiSelectDialogInstance = {
    id,
    doctype: opts.doctype,
    options: snapshot.options,
    dialog: {
      show() {
        snapshot.open = true;
        activeMultiSelects.set(id, rec);
        rebuildMultiSelectSnapshots();
      },
      hide() {
        snapshot.open = false;
        activeMultiSelects.delete(id);
        rebuildMultiSelectSnapshots();
      },
      get_values() {
        return { ...rec.dataValues };
      },
      async set_value(fieldname: string, value: unknown) {
        rec.dataValues[fieldname] = value;
      },
      fields_dict: {},
    },
    get_checked_values() {
      return [...rec.selectedNames];
    },
    clear_checked_values() {
      rec.selectedNames = [];
    },
    setSelectedNames(names: string[]) {
      rec.selectedNames = [...names];
    },
    setDataValues(values: Record<string, unknown>) {
      rec.dataValues = { ...values };
    },
  };

  rec.instance = instance;
  activeMultiSelects.set(id, rec);
  rebuildMultiSelectSnapshots();

  return instance;
}
