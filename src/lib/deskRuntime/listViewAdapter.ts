/**
 * Generic Frappe Desk `ListView` proxy (`cur_list`) for `meta.__list_js`,
 * `meta.__custom_list_js`, and `Client Script` (`view = "List"`).
 *
 * Covers the standard `listview` and `listview.page` methods used across
 * Frappe core (`ToDo`, `File`, `Comment`), ERPNext, HRMS (`Attendance`,
 * `Leave Application`, `Payroll Entry`), and custom Frappe apps.
 */

import type { DocTypeMeta, Document } from '../../core/types';
import type { ListViewProxy } from '../scripts/scriptContext';
import { getOrCreateFrappeRuntime } from './frappeGlobal';

export interface DeskListViewProxy extends ListViewProxy {
  meta?: DocTypeMeta | null;
  readonly data: Document[];
  columns: Array<Record<string, unknown>>;
  enabled: boolean;
  view: string;
  list_view_settings: Record<string, unknown>;
  page: ListViewProxy['page'] & {
    set_title: (title: string) => void;
    set_title_sub: (subtitle: string) => void;
    set_indicator: (label: string, color?: string) => void;
    clear_indicator: () => void;
    set_primary_action: (label: string, handler?: () => void) => Record<string, unknown>;
    set_secondary_action: (label: string, handler?: () => void) => Record<string, unknown>;
    remove_inner_button: (label: string, group?: string) => void;
    clear_inner_toolbar: () => void;
    add_menu_item: (label: string, handler: () => void) => void;
    add_custom_menu_item: (parent: unknown, label: string, handler: () => void) => void;
    add_custom_button_group: (label: string) => Record<string, unknown>;
    add_button: (label: string, handler: () => void) => Record<string, unknown>;
    add_field: (df: Record<string, unknown>) => Record<string, unknown>;
    fields_dict: Record<string, Record<string, unknown>>;
    sidebar: Record<string, unknown>;
    btn_primary: Record<string, unknown>;
    btn_secondary: Record<string, unknown>;
    $title_area: Record<string, unknown>;
  };
  get_checked_items: (onlyNames?: boolean) => Document[] & string[];
  call_for_selected_items: (
    method: string,
    args?: Record<string, unknown>,
    callback?: (r: unknown) => void,
  ) => Promise<unknown>;
  render_header: () => void;
  setup_columns: () => void;
  refresh_columns: () => void;
  apply_column_widths: () => void;
  get_list_settings: () => Record<string, unknown>;
  get_group_by_count: () => void;
  filter_area: {
    get: () => unknown[];
    add: (...args: unknown[]) => Promise<void>;
    remove: (...args: unknown[]) => Promise<void>;
    clear: () => Promise<void>;
    standard_filters_wrapper: Record<string, unknown>;
  };
  list_filter: {
    active_layout_name: string | null;
    get_active_layout: () => null;
    can_edit_layout: () => boolean;
    update_layout_columns: () => void;
  };
}

export interface CreateDeskListViewProxyOptions {
  doctype: string;
  meta?: DocTypeMeta | null;
  getData: () => Document[];
  getSelectedNames: () => Set<string>;
  refresh: () => void | Promise<void>;
  addToolbarButton: (label: string, handler: () => void, group?: string) => void;
  addBulkAction: (label: string, handler: () => void) => void;
  onTitleChange?: (title: string) => void;
}

function createNoopElementProxy(): Record<string, unknown> {
  const jq = (globalThis as Record<string, unknown>).$ as ((sel?: unknown) => Record<string, unknown>) | undefined;
  return jq ? jq() : { length: 0 };
}

/**
 * Builds a Desk-compatible `ListView` proxy backed by Vyogo Desk's `SmartList` state & registries.
 */
export function createDeskListViewProxy(options: CreateDeskListViewProxyOptions): DeskListViewProxy {
  const {
    doctype,
    meta,
    getData,
    getSelectedNames,
    refresh,
    addToolbarButton,
    addBulkAction,
    onTitleChange,
  } = options;

  const fieldsDict: Record<string, Record<string, unknown>> = {};
  const listSettings: Record<string, unknown> = {};

  const getCheckedItems = ((onlyNames?: boolean) => {
    const selected = getSelectedNames();
    const rows = getData().filter((row) => selected.has(row.name));
    if (onlyNames) {
      return rows.map((row) => row.name);
    }
    return rows;
  }) as DeskListViewProxy['get_checked_items'];

  const proxy: DeskListViewProxy = {
    doctype,
    meta,
    get data() {
      return getData();
    },
    columns: [],
    enabled: true,
    view: 'List',
    list_view_settings: listSettings,
    page: {
      add_inner_button: (label: string, handler: () => void, group?: string) => {
        if (typeof handler === 'function') {
          addToolbarButton(label, handler, group);
        }
      },
      add_action_item: (label: string, handler: () => void) => {
        if (typeof handler === 'function') {
          addBulkAction(label, handler);
        }
      },
      add_menu_item: (label: string, handler: () => void) => {
        if (typeof handler === 'function') {
          addToolbarButton(label, handler, 'Actions');
        }
      },
      add_custom_menu_item: (_parent: unknown, label: string, handler: () => void) => {
        if (typeof handler === 'function') {
          addToolbarButton(label, handler, 'Actions');
        }
      },
      add_custom_button_group: () => createNoopElementProxy(),
      add_button: (label: string, handler: () => void) => {
        if (typeof handler === 'function') {
          addToolbarButton(label, handler);
        }
        return createNoopElementProxy();
      },
      set_title: (title: string) => {
        if (typeof title === 'string' && title.trim()) {
          onTitleChange?.(title.trim());
        }
      },
      set_title_sub: () => {},
      set_indicator: () => {},
      clear_indicator: () => {},
      set_primary_action: () => createNoopElementProxy(),
      set_secondary_action: () => createNoopElementProxy(),
      remove_inner_button: () => {},
      clear_inner_toolbar: () => {},
      add_field: (df: Record<string, unknown>) => {
        const fieldname = typeof df?.fieldname === 'string' ? df.fieldname : `field_${Object.keys(fieldsDict).length}`;
        let currentValue = df?.default;
        const fieldProxy: Record<string, unknown> = {
          df,
          get value() {
            return currentValue;
          },
          set value(v: unknown) {
            currentValue = v;
          },
          get_value: () => currentValue,
          set_value: (v: unknown) => {
            currentValue = v;
            return Promise.resolve();
          },
          $wrapper: createNoopElementProxy(),
        };
        fieldsDict[fieldname] = fieldProxy;
        return fieldProxy;
      },
      fields_dict: fieldsDict,
      sidebar: createNoopElementProxy(),
      btn_primary: createNoopElementProxy(),
      btn_secondary: createNoopElementProxy(),
      $title_area: createNoopElementProxy(),
    },
    get_checked_items: getCheckedItems,
    refresh: () => {
      void refresh();
    },
    async call_for_selected_items(method, args = {}, callback) {
      const names = getCheckedItems(true);
      if (names.length === 0) return undefined;
      const frappe = getOrCreateFrappeRuntime();
      const res = await frappe.call({
        method,
        args: { ...args, names: JSON.stringify(names) },
        callback: (r) => {
          callback?.(r);
          void refresh();
        },
      });
      return res;
    },
    render_header: () => {},
    setup_columns: () => {},
    refresh_columns: () => {},
    apply_column_widths: () => {},
    get_list_settings: () => listSettings,
    get_group_by_count: () => {},
    filter_area: {
      get: () => [],
      add: async () => {},
      remove: async () => {},
      clear: async () => {},
      standard_filters_wrapper: createNoopElementProxy(),
    },
    list_filter: {
      active_layout_name: null,
      get_active_layout: () => null,
      can_edit_layout: () => false,
      update_layout_columns: () => {},
    },
  };

  return proxy;
}
