/**
 * Generic bridge for Frappe Desk `frappe.ui.form.MultiSelectDialog`, powering
 * `erpnext.utils.map_current_doc` ("Get Items From -> Purchase Order / Purchase Receipt /
 * Sales Order / Delivery Note / Quotation / Material Request / etc.") across ERPNext,
 * HRMS, and custom Frappe apps.
 */

import { createSubscribable } from '../../core/registry/createSubscribable';
import type { DeskDialogFieldDef } from './dialogBridge';

export interface DeskMultiSelectSetterDef extends DeskDialogFieldDef {
  fieldname: string;
  mandatory?: boolean | 0 | 1;
  change?: () => void;
  get_query?: () => unknown;
}

export interface NormalizedMultiSelectSetter {
  fieldname: string;
  label?: string;
  fieldtype?: string;
  options?: string;
  defaultValue?: unknown;
  readOnly: boolean;
  reqd: boolean;
  /** True when explicitly supplied via an array descriptor (takes precedence over DocType meta). */
  fromArray: boolean;
  change?: () => void;
  onchange?: () => void;
  get_query?: () => unknown;
}

export function normalizeMultiSelectSetters(
  setters?: Record<string, unknown> | DeskMultiSelectSetterDef[],
  readOnlySetters?: string[],
): NormalizedMultiSelectSetter[] {
  const roSet = new Set(readOnlySetters ?? []);
  if (!setters) return [];

  if (Array.isArray(setters)) {
    const out: NormalizedMultiSelectSetter[] = [];
    for (const item of setters) {
      if (!item || typeof item !== 'object') continue;
      const fn = typeof item.fieldname === 'string' ? item.fieldname.trim() : '';
      if (!fn) continue;
      out.push({
        fieldname: fn,
        label: item.label,
        fieldtype: item.fieldtype,
        options: typeof item.options === 'string' ? item.options : undefined,
        defaultValue: item.default,
        readOnly: Boolean(item.read_only) || roSet.has(fn),
        reqd: Boolean(item.reqd || item.mandatory),
        fromArray: true,
        change: typeof item.change === 'function' ? item.change : undefined,
        onchange: typeof item.onchange === 'function' ? item.onchange : undefined,
        get_query: typeof item.get_query === 'function' ? item.get_query : undefined,
      });
    }
    return out;
  }

  if (typeof setters === 'object') {
    const out: NormalizedMultiSelectSetter[] = [];
    for (const [key, val] of Object.entries(setters)) {
      if (!key) continue;
      // Defensive guard: if a caller passed an object-shaped field descriptor under a key, unwrap it.
      if (val && typeof val === 'object' && !Array.isArray(val) && 'fieldname' in (val as Record<string, unknown>)) {
        const desc = val as DeskMultiSelectSetterDef;
        const fn = typeof desc.fieldname === 'string' && desc.fieldname.trim() ? desc.fieldname.trim() : key;
        out.push({
          fieldname: fn,
          label: desc.label,
          fieldtype: desc.fieldtype,
          options: typeof desc.options === 'string' ? desc.options : undefined,
          defaultValue: desc.default,
          readOnly: Boolean(desc.read_only) || roSet.has(fn),
          reqd: Boolean(desc.reqd || desc.mandatory),
          fromArray: true,
          change: typeof desc.change === 'function' ? desc.change : undefined,
          onchange: typeof desc.onchange === 'function' ? desc.onchange : undefined,
          get_query: typeof desc.get_query === 'function' ? desc.get_query : undefined,
        });
        continue;
      }
      out.push({
        fieldname: key,
        defaultValue: val,
        readOnly: roSet.has(key),
        reqd: false,
        fromArray: false,
      });
    }
    return out;
  }

  return [];
}

export interface DeskMultiSelectDialogOptions {
  doctype: string;
  target?: unknown;
  date_field?: string;
  setters?: Record<string, unknown> | DeskMultiSelectSetterDef[];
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
  setterValues: Record<string, unknown>;
  dataValues: Record<string, unknown>;
  searchTerm: string;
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
  updateSetterValues(id: string, values: Record<string, unknown>): void {
    const rec = activeMultiSelects.get(id);
    if (!rec) return;
    rec.setterValues = { ...values };
  },
  updateSearchTerm(id: string, term: string): void {
    const rec = activeMultiSelects.get(id);
    if (!rec) return;
    rec.searchTerm = term;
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

  const initialSetterValues: Record<string, unknown> = {};
  const normalizedSetters = normalizeMultiSelectSetters(opts.setters, opts.read_only_setters);
  for (const s of normalizedSetters) {
    if (s.defaultValue !== undefined && s.defaultValue !== null) {
      initialSetterValues[s.fieldname] = s.defaultValue;
    }
  }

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
    setterValues: initialSetterValues,
    dataValues: initialDataValues,
    searchTerm: '',
  };

  const fieldsDict: Record<string, unknown> = {
    search_term: {
      df: { fieldname: 'search_term', fieldtype: 'Data', label: 'Name' },
      get_value: () => rec.searchTerm,
      set_value: async (val: unknown) => {
        rec.searchTerm = String(val ?? '');
      },
    },
  };
  for (const s of normalizedSetters) {
    fieldsDict[s.fieldname] = {
      df: {
        fieldname: s.fieldname,
        label: s.label,
        fieldtype: s.fieldtype ?? 'Data',
        options: s.options,
        read_only: s.readOnly ? 1 : 0,
      },
      get_value: () => rec.setterValues[s.fieldname],
      set_value: async (val: unknown) => {
        rec.setterValues[s.fieldname] = val;
      },
    };
  }
  for (const df of opts.data_fields ?? []) {
    if (!df.fieldname) continue;
    fieldsDict[df.fieldname] = {
      df,
      get_value: () => rec.dataValues[df.fieldname],
      set_value: async (val: unknown) => {
        rec.dataValues[df.fieldname] = val;
      },
    };
  }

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
        return { ...rec.setterValues, ...rec.dataValues };
      },
      async set_value(fieldname: string, value: unknown) {
        if (fieldname in rec.setterValues || normalizedSetters.some((s) => s.fieldname === fieldname)) {
          rec.setterValues[fieldname] = value;
        } else {
          rec.dataValues[fieldname] = value;
        }
      },
      fields_dict: fieldsDict,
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
