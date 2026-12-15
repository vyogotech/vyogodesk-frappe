// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { createFormStore } from '../../../store/formStore';
import { createFormController, createNewDocument } from '../../../controllers/FormController';
import { createFrappeClient } from '../../api/client';
import type { DocTypeMeta, Document } from '../../../core/types';
import { DeskDialogHost } from '../../../components/DeskDialogHost';
import {
  applyBootPayload,
  clearPendingMappedDoc,
  consumePendingMappedDoc,
  createDeskFrmAdapter,
  createDeskListViewProxy,
  createJQueryShim,
  deskExtendCscript,
  deskMoment,
  ensureDeskRuntimeInstalled,
  evaluateDeskScript,
  extractAppBundleUrlsFromAppHtml,
  extractBootJsonFromAppHtml,
  getLocalsStore,
  getOrCreateFrappeRuntime,
  initializeDeskRuntime,
  resetDeskRuntime,
  roundNumber,
} from '../index';
import {
  getScriptSessionUser,
  setScriptRouterNavigate,
  setScriptSessionUser,
} from '../../scripts/scriptContext';

const mockCall = vi.fn();
const mockGetMeta = vi.fn();
const mockGetDoc = vi.fn();
const mockGetList = vi.fn();
const mockSetCsrfToken = vi.fn();

vi.mock('../../api/client', async () => {
  const actual = await vi.importActual<typeof import('../../api/client')>('../../api/client');
  return {
    ...actual,
    getFrappeClient: () => ({
      call: mockCall,
      getMeta: mockGetMeta,
      getDoc: mockGetDoc,
      getList: mockGetList,
      saveDoc: vi.fn(),
      deleteDoc: vi.fn(),
      getCount: vi.fn(),
      searchLink: vi.fn().mockResolvedValue([]),
      getLoggedUser: vi.fn().mockResolvedValue('Administrator'),
      uploadFile: vi.fn(),
      downloadFile: vi.fn(),
      setCsrfToken: mockSetCsrfToken,
      onAuthFailure: vi.fn(() => () => undefined),
    }),
  };
});

describe('deskRuntime core', () => {
  beforeEach(() => {
    resetDeskRuntime();
    mockCall.mockReset();
    mockGetMeta.mockReset();
    mockGetDoc.mockReset();
    mockGetList.mockReset();
    mockSetCsrfToken.mockReset();
  });

  afterEach(() => {
    resetDeskRuntime();
    vi.restoreAllMocks();
  });

  describe('bootLoader', () => {
    it('extracts balanced frappe.boot JSON and non-core app bundles from /app HTML', () => {
      const sampleHtml = `
        <html>
          <head>
            <script src="/assets/frappe/dist/js/libs.bundle.111.js"></script>
            <script src="/assets/frappe/dist/js/desk.bundle.222.js"></script>
            <script src="/assets/erpnext/dist/js/erpnext.bundle.U2ELTKY4.js"></script>
            <script src="/assets/hrms/dist/js/hrms.bundle.999.js"></script>
          </head>
          <body>
            <script>
              window.dev_server = 0;
              frappe.boot = {"sysdefaults":{"currency_precision":"2","float_precision":"3"},"user":{"name":"Administrator","roles":["System Manager"]},"nested":{"msg":"brace } inside string"}};
              frappe.csrf_token = "tok123";
            </script>
          </body>
        </html>
      `;

      const boot = extractBootJsonFromAppHtml(sampleHtml);
      expect(boot).not.toBeNull();
      expect(boot?.sysdefaults?.currency_precision).toBe('2');
      expect((boot?.nested as { msg: string })?.msg).toBe('brace } inside string');

      const bundles = extractAppBundleUrlsFromAppHtml(sampleHtml);
      expect(bundles).toEqual([
        '/assets/erpnext/dist/js/erpnext.bundle.U2ELTKY4.js',
        '/assets/hrms/dist/js/hrms.bundle.999.js',
      ]);
    });

    it('falls back to /assets/assets.json and get_versions when /app fails', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/app')) {
          return new Response('Not Found', { status: 404 });
        }
        if (url.endsWith('/assets/assets.json')) {
          return new Response(
            JSON.stringify({
              'frappe.bundle.js': '/assets/frappe/dist/js/desk.bundle.AAA.js',
              'erpnext.bundle.js': '/assets/erpnext/dist/js/erpnext.bundle.XYZ.js',
            }),
            { status: 200 },
          );
        }
        if (url.includes('/assets/erpnext/dist/js/erpnext.bundle.XYZ.js')) {
          return new Response(
            'frappe.provide("erpnext.testFlag"); erpnext.testFlag.loaded = true;',
            { status: 200 },
          );
        }
        return new Response('', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);
      mockCall.mockImplementation(async (method: string) => {
        if (method === 'frappe.utils.change_log.get_versions') {
          return { frappe: { version: '16.0.0' }, erpnext: { version: '16.0.0' } };
        }
        return {};
      });

      await initializeDeskRuntime();
      const g = globalThis as Record<string, unknown>;
      expect((g.erpnext as { testFlag?: { loaded?: boolean } })?.testFlag?.loaded).toBe(true);
    });
  });

  describe('jqueryShim & deskGlobals', () => {
    it('supports $.extend deep merge, $.each, $.grep, $.map, and safe no-op selectors', () => {
      const $ = createJQueryShim();
      const target = { a: 1, nested: { x: 10, keep: true } };
      const merged = $.extend(true, target, { nested: { x: 20, y: 30 }, b: 2 }) as {
        a: number;
        b: number;
        nested: { x: number; y: number; keep: boolean };
      };
      expect(merged.nested).toEqual({ x: 20, y: 30, keep: true });
      expect(merged.b).toBe(2);

      const seen: number[] = [];
      $.each([10, 20, 30], (_idx, val) => {
        seen.push(val);
        if (val === 20) return false;
        return true;
      });
      expect(seen).toEqual([10, 20]);

      expect($.grep([1, 2, 3, 4], (n) => n % 2 === 0)).toEqual([2, 4]);
      expect($.map([1, 2], (n) => [n, n * 10])).toEqual([1, 10, 2, 20]);
      expect($.isArray([])).toBe(true);
      expect($.isPlainObject({})).toBe(true);

      // Safe no-op DOM calls
      expect(() => {
        const jq = ($('#nonexistent') as unknown as {
          find: (s: string) => { addClass: (c: string) => { toggle: (v: boolean) => { length: number } } };
        })
          .find('.child')
          .addClass('foo')
          .toggle(false);
        expect(jq.length).toBe(0);
      }).not.toThrow();
    });

    it('implements precision, flt, roundNumber, ES6 extend_cscript inheritance, and moment', () => {
      ensureDeskRuntimeInstalled();
      const frappe = getOrCreateFrappeRuntime();
      frappe.sys_defaults.currency_precision = '2';

      const g = globalThis as Record<string, unknown>;
      const flt = g.flt as (v: unknown, p?: number) => number;
      const cint = g.cint as (v: unknown) => number;
      const precision = g.precision as (fn: string, d?: Record<string, unknown>) => number;

      expect(flt('1,234.567', 2)).toBe(1234.57);
      expect(roundNumber(10.005, 2)).toBe(10.01);
      expect(cint('42')).toBe(42);
      expect(precision('grand_total')).toBe(2);

      class BaseController {
        frm: { marker: string };
        constructor(opts: { frm: { marker: string } }) {
          this.frm = opts.frm;
        }
        calc(): string {
          return `base:${this.frm.marker}`;
        }
      }
      class ChildController extends BaseController {
        calc(): string {
          return `${super.calc()}+child`;
        }
      }

      const cscript: Record<string, unknown> = {};
      deskExtendCscript(cscript, new ChildController({ frm: { marker: 'ok' } }));
      expect((cscript.calc as () => string)()).toBe('base:ok+child');

      expect(deskMoment('2026-05-10').add(5, 'days').format('YYYY-MM-DD')).toBe('2026-05-15');
    });
  });

  describe('ScriptManager & frmAdapter', () => {
    const invoiceMeta: DocTypeMeta = {
      name: 'Sales Invoice',
      module: 'Accounts',
      fields: [
        { fieldname: 'customer', fieldtype: 'Link', options: 'Customer', label: 'Customer' },
        {
          fieldname: 'customer_name',
          fieldtype: 'Data',
          label: 'Customer Name',
          fetch_from: 'customer.customer_name',
        },
        { fieldname: 'total', fieldtype: 'Currency', label: 'Total' },
        { fieldname: 'items', fieldtype: 'Table', options: 'Sales Invoice Item', label: 'Items' },
      ],
      __js: `
        erpnext = window.erpnext || {};
        erpnext.BaseTx = class BaseTx extends frappe.ui.form.Controller {
          compute_totals() {
            const items = this.frm.doc.items || [];
            let sum = 0;
            for (const row of items) {
              row.amount = flt(row.qty) * flt(row.rate);
              sum += flt(row.amount);
            }
            this.frm.doc.total = sum;
            this.frm.refresh_field('items');
            this.frm.refresh_field('total');
          }
        };
        erpnext.SalesCtrl = class SalesCtrl extends erpnext.BaseTx {
          onload() {
            this.frm.doc._loaded_marker = 'yes';
          }
          qty(doc, cdt, cdn) {
            const row = locals[cdt][cdn];
            if (row) row.amount = flt(row.qty) * flt(row.rate);
            this.compute_totals();
          }
        };
        extend_cscript(cur_frm.cscript, new erpnext.SalesCtrl({ frm: cur_frm }));
        frappe.ui.form.on('Sales Invoice', {
          refresh() {
            throw new Error('non-fatal hook error');
          },
          customer(frm) {
            frm.doc._custom_hook_ran = true;
          },
        });
      `,
    };

    const childMeta: DocTypeMeta = {
      name: 'Sales Invoice Item',
      module: 'Accounts',
      fields: [
        { fieldname: 'item_code', fieldtype: 'Link', options: 'Item' },
        { fieldname: 'qty', fieldtype: 'Float' },
        { fieldname: 'rate', fieldtype: 'Currency' },
        { fieldname: 'amount', fieldtype: 'Currency' },
      ],
    };

    it('executes ES6 cscript inheritance, flushes locals mutations to formStore, runs fetch_from, and isolates errors', async () => {
      ensureDeskRuntimeInstalled();
      mockCall.mockImplementation(async (method: string) => {
        if (method === 'frappe.client.get_value') {
          return { customer_name: 'Acme Corp' };
        }
        return {};
      });

      const doc: Document = {
        doctype: 'Sales Invoice',
        name: 'SINV-0001',
        creation: '2026-01-01 00:00:00',
        total: 0,
        items: [{ name: 'row-1', doctype: 'Sales Invoice Item', idx: 1, qty: 2, rate: 50, amount: 0 }],
      };

      const store = createFormStore(doc);
      store.getState().setMetaBundle({ 'Sales Invoice Item': childMeta }, {});
      const client = createFrappeClient('http://localhost');
      const controller = createFormController(store, invoiceMeta, false, client);
      const adapter = createDeskFrmAdapter(controller, store);
      controller.attachDeskAdapter(adapter);

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      adapter.script_manager.setup();
      await adapter.runLifecycleEvent('onload', { markDirty: false });
      await adapter.runLifecycleEvent('refresh', { markDirty: false });

      // Existing saved document remains clean after onload/refresh
      expect(store.getState().isDirty).toBe(false);
      // Error in refresh hook did not crash form lifecycle
      expect(warnSpy).toHaveBeenCalled();

      // Child table script execution updates row amount & parent total via locals[cdt][cdn]
      const locals = getLocalsStore();
      expect(locals['Sales Invoice Item']['row-1']).toBeDefined();
      await adapter.script_manager.trigger('qty', 'Sales Invoice Item', 'row-1');
      expect((store.getState().draft.items as Record<string, unknown>[])[0].amount).toBe(100);
      expect(store.getState().draft.total).toBe(100);

      // fetch_from resolves automatically on customer change
      await controller.set_value('customer', 'CUST-1');
      await waitFor(() => {
        expect(store.getState().draft.customer_name).toBe('Acme Corp');
      });

      // after_ajax runs after in-flight call finishes
      const frappe = getOrCreateFrappeRuntime();
      let afterAjaxCalled = false;
      frappe.after_ajax(() => {
        afterAjaxCalled = true;
      });
      await waitFor(() => {
        expect(afterAjaxCalled).toBe(true);
      });

      adapter.dispose();

      // Re-opening the form deduplicates meta.__js handlers (does not stack refresh handlers)
      const secondAdapter = createDeskFrmAdapter(controller, store);
      secondAdapter.script_manager.setup();
      expect(frappe.ui.form.get_handlers('Sales Invoice', 'customer').length).toBe(1);
      secondAdapter.dispose();
    });

    it('supports cur_frm.script_manager.make(), boot.docs default, Table=[] init, get_query setter, and frm.refresh()', async () => {
      ensureDeskRuntimeInstalled();
      const frappe = getOrCreateFrappeRuntime();
      // erpnext.bundle.js reads frappe.boot.docs.filter(...) before /app boot hydration
      expect(Array.isArray(frappe.boot.docs)).toBe(true);

      mockCall.mockImplementation(async (method: string) => {
        if (method === 'erpnext.accounts.party.get_party_details') {
          return {
            credit_to: 'Creditors - vyg',
            due_date: '2026-12-31',
            currency: 'INR',
          };
        }
        return {};
      });

      const purchaseMeta: DocTypeMeta = {
        name: 'Purchase Invoice',
        module: 'Accounts',
        fields: [
          { fieldname: 'company', fieldtype: 'Link', options: 'Company', label: 'Company' },
          { fieldname: 'supplier', fieldtype: 'Link', options: 'Supplier', label: 'Supplier' },
          { fieldname: 'credit_to', fieldtype: 'Link', options: 'Account', label: 'Credit To', reqd: true },
          { fieldname: 'due_date', fieldtype: 'Date', label: 'Due Date' },
          { fieldname: 'currency', fieldtype: 'Link', options: 'Currency', label: 'Currency' },
          { fieldname: 'items', fieldtype: 'Table', options: 'Purchase Invoice Item', label: 'Items' },
          { fieldname: 'payment_schedule', fieldtype: 'Table', options: 'Payment Schedule', label: 'Payment Schedule' },
        ],
        __js: `
          window._piTestCtrl = class PurchaseInvoiceCtrl extends frappe.ui.form.Controller {
            setup() {
              // Ensure missing optional child fields don't crash setup()
              this.frm.fields_dict["items"].grid.get_field("discount_account").get_query = function () {
                return { filters: { is_group: 0 } };
              };
            }
            supplier() {
              const frm = this.frm;
              // Table fields must already be arrays on new docs (matches ERPNext TransactionController)
              if (!Array.isArray(frm.doc.items) || !Array.isArray(frm.doc.payment_schedule)) {
                throw new Error("Expected Table fields to be initialized as arrays");
              }
              frappe.call({
                method: "erpnext.accounts.party.get_party_details",
                args: { party: frm.doc.supplier, company: frm.doc.company },
                callback: (r) => {
                  if (r.message) {
                    frappe.run_serially([
                      () => frm.set_value(r.message),
                      () => frm.refresh(),
                    ]);
                  }
                },
              });
            }
            due_date(doc) {
              if (doc.payment_schedule.length === 1) {
                doc.payment_schedule[0].due_date = doc.due_date;
              }
            }
          };
          cur_frm.script_manager.make(window._piTestCtrl);
          cur_frm.fields_dict["credit_to"].get_query = function (doc) {
            return { filters: { account_type: "Payable", company: doc.company } };
          };
          frappe.ui.form.on("Purchase Invoice", {
            refresh(frm) {
              frm.doc._refreshed_after_party = true;
            },
          });
        `,
      };

      const itemChildMeta: DocTypeMeta = {
        name: 'Purchase Invoice Item',
        module: 'Accounts',
        fields: [{ fieldname: 'item_code', fieldtype: 'Link', options: 'Item' }],
      };

      const initialDoc = createNewDocument('Purchase Invoice', purchaseMeta);
      initialDoc.company = 'vyogo tech';
      expect(initialDoc.items).toEqual([]);
      expect(initialDoc.payment_schedule).toEqual([]);

      const store = createFormStore(initialDoc);
      store.getState().setMetaBundle({ 'Purchase Invoice Item': itemChildMeta }, {});
      const client = createFrappeClient('http://localhost');
      const controller = createFormController(store, purchaseMeta, true, client);
      const adapter = createDeskFrmAdapter(controller, store);
      controller.attachDeskAdapter(adapter);

      const warnings: unknown[][] = [];
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
        warnings.push(args);
      });

      adapter.script_manager.setup();
      await adapter.runLifecycleEvent('onload');
      await adapter.runLifecycleEvent('refresh');

      // Direct fields_dict["credit_to"].get_query assignment propagated link_filters
      expect(store.getState().overrides.get('credit_to')?.link_filters).toEqual({
        account_type: 'Payable',
        company: 'vyogo tech',
      });

      await controller.set_value('supplier', 'Apex Hardware India');
      await waitFor(() => {
        expect(store.getState().draft.credit_to).toBe('Creditors - vyg');
        expect(store.getState().draft.due_date).toBe('2026-12-31');
        expect(store.getState().draft.currency).toBe('INR');
        expect(store.getState().draft._refreshed_after_party).toBe(true);
      });

      expect(warnings).toEqual([]);
      warnSpy.mockRestore();
      adapter.dispose();
    });

    it('provides frappe.perm and DeskListViewProxy shims for HRMS Attendance and Frappe ToDo list scripts', async () => {
      ensureDeskRuntimeInstalled();
      applyBootPayload({
        user: {
          name: 'Administrator',
          roles: ['System Manager', 'HR Manager'],
          can_create: ['Attendance', 'ToDo'],
          can_read: ['Attendance', 'ToDo'],
        },
      });
      const frappe = getOrCreateFrappeRuntime();
      expect(frappe.perm.has_perm('Attendance', 0, 'create')).toBe(true);
      expect(frappe.perm.has_perm('Attendance', 0, 'read')).toBe(true);

      const addedButtons: string[] = [];
      const titles: string[] = [];
      const proxy = createDeskListViewProxy({
        doctype: 'Attendance',
        getData: () => [{ name: 'HR-ATT-001', doctype: 'Attendance' }],
        getSelectedNames: () => new Set(['HR-ATT-001']),
        refresh: vi.fn(),
        addToolbarButton: (label) => addedButtons.push(label),
        addBulkAction: vi.fn(),
        onTitleChange: (t) => titles.push(t),
      });

      expect(proxy.get_checked_items()).toEqual([{ name: 'HR-ATT-001', doctype: 'Attendance' }]);
      expect(proxy.get_checked_items(true)).toEqual(['HR-ATT-001']);

      // Mirrors hrms attendance_list.js + frappe todo_list.js onload hooks
      evaluateDeskScript(
        `
          frappe.listview_settings["Attendance"] = {
            onload(list_view) {
              if (frappe.perm.has_perm("Attendance", 0, "create")) {
                list_view.page.add_inner_button(__("Mark Attendance"), () => {});
              }
              list_view.page.set_title(__("Attendance"));
            }
          };
        `,
        'Attendance.__list_js',
        'doctype_js',
        'Attendance',
      );
      await frappe.listview_settings['Attendance']?.onload?.(proxy);
      expect(addedButtons).toEqual(['Mark Attendance']);
      expect(titles).toEqual(['Attendance']);
    });
  });

  describe('DeskDialogHost', () => {
    it('renders frappe.ui.Dialog via shadcn Dialog, accepts input, calls primary_action, and closes', async () => {
      ensureDeskRuntimeInstalled();
      const frappe = getOrCreateFrappeRuntime();
      const submitted: Record<string, unknown>[] = [];

      render(<DeskDialogHost />);

      const dialog = new frappe.ui.Dialog({
        title: 'Create Payment Entry',
        fields: [
          { fieldname: 'reference_no', label: 'Reference No', fieldtype: 'Data', reqd: 1, default: '' },
        ],
        primary_action_label: 'Create',
        primary_action(values) {
          submitted.push(values);
          dialog.hide();
        },
      });
      act(() => {
        dialog.show();
      });

      expect(await screen.findByText('Create Payment Entry')).toBeTruthy();

      const input = screen.getByPlaceholderText('Reference No') as HTMLInputElement;
      fireEvent.change(input, { target: { value: 'CHQ-101' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => {
        expect(submitted).toEqual([{ reference_no: 'CHQ-101' }]);
      });
      await waitFor(() => {
        expect(screen.queryByText('Create Payment Entry')).toBeNull();
      });
    });

    it('renders frappe.ui.form.MultiSelectDialog, selects Purchase Orders, invokes action, and syncs mapped items', async () => {
      ensureDeskRuntimeInstalled();
      const frappe = getOrCreateFrappeRuntime();

      mockGetMeta.mockResolvedValueOnce({
        meta: {
          name: 'Purchase Order',
          module: 'Buying',
          fields: [
            { fieldname: 'supplier', fieldtype: 'Data', label: 'Supplier' },
            { fieldname: 'status', fieldtype: 'Data', label: 'Status' },
          ],
        },
        childMetas: {},
        docperms: [],
      });
      mockGetList.mockResolvedValueOnce({
        rows: [
          {
            name: 'PUR-ORD-2026-00002',
            supplier: 'Apex Hardware India',
            status: 'To Receive and Bill',
          },
        ],
        keys: ['name', 'supplier', 'status'],
        totalCount: 1,
        hasMore: false,
      });

      const received: string[][] = [];
      render(<DeskDialogHost />);

      let dlg: { dialog: { hide: () => void } } | null = null;
      act(() => {
        dlg = new frappe.ui.form.MultiSelectDialog({
          doctype: 'Purchase Order',
          setters: { supplier: 'Apex Hardware India' },
          get_query: () => ({ filters: { docstatus: 1, company: 'vyogo tech' } }),
          action(selections) {
            received.push(selections);
            dlg?.dialog.hide();
          },
        });
      });

      expect(await screen.findByText('Select Purchase Order')).toBeTruthy();
      const poRow = await screen.findByText('PUR-ORD-2026-00002');
      fireEvent.click(poRow);

      const getItemsBtn = screen.getByRole('button', { name: 'Get Items' });
      fireEvent.click(getItemsBtn);

      await waitFor(() => {
        expect(received).toEqual([['PUR-ORD-2026-00002']]);
      });
      await waitFor(() => {
        expect(screen.queryByText('Select Purchase Order')).toBeNull();
      });

      // Verify frappe.call stringifies array/object args per Desk request.js:422-428 (Frappe v16 Pydantic contract)
      mockCall.mockResolvedValueOnce({ doctype: 'Purchase Invoice', supplier: 'Apex Hardware India', items: [] });
      await frappe.call({
        method: 'frappe.model.mapper.map_docs',
        args: {
          method: 'erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice',
          source_names: ['PUR-ORD-2026-00002'],
          target_doc: { doctype: 'Purchase Invoice', name: 'new-purchase-invoice-1' },
        },
      });
      expect(mockCall).toHaveBeenCalledWith('frappe.model.mapper.map_docs', {
        method: 'erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice',
        source_names: '["PUR-ORD-2026-00002"]',
        target_doc: '{"doctype":"Purchase Invoice","name":"new-purchase-invoice-1"}',
      });
    });

    it('handles array-form MultiSelectDialog setters (e.g. Sales Order -> Get Items From -> Quotation)', async () => {
      ensureDeskRuntimeInstalled();
      const frappe = getOrCreateFrappeRuntime();

      mockGetMeta.mockResolvedValueOnce({
        meta: {
          name: 'Quotation',
          module: 'Selling',
          fields: [
            { fieldname: 'party_name', fieldtype: 'Dynamic Link', label: 'Party', options: 'quotation_to' },
            { fieldname: 'transaction_date', fieldtype: 'Date', label: 'Date' },
            { fieldname: 'status', fieldtype: 'Select', label: 'Status' },
          ],
        },
        childMetas: {},
        docperms: [],
      });
      mockGetList.mockResolvedValueOnce({
        rows: [
          {
            name: 'SAL-QTN-2026-00001',
            party_name: 'Acme Corp',
            transaction_date: '2026-12-01',
            status: 'Open',
          },
        ],
        keys: ['name', 'party_name', 'transaction_date', 'status'],
        totalCount: 1,
        hasMore: false,
      });

      const received: Array<{ selections: string[]; args?: Record<string, unknown> }> = [];
      render(<DeskDialogHost />);

      const dlgRef: { current: { dialog: { hide: () => void; fields_dict: Record<string, { get_value: () => unknown }> } } | null } = {
        current: null,
      };
      act(() => {
        dlgRef.current = new frappe.ui.form.MultiSelectDialog({
          doctype: 'Quotation',
          setters: [
            {
              label: 'Customer',
              fieldname: 'party_name',
              fieldtype: 'Link',
              options: 'Customer',
              default: 'Acme Corp',
            },
          ],
          get_query: () => ({
            filters: {
              company: 'vyogo tech',
              docstatus: 1,
              status: ['not in', ['Lost', 'Ordered']],
            },
          }),
          allow_child_item_selection: true,
          child_fieldname: 'items',
          action(selections, args) {
            received.push({ selections, args });
            dlgRef.current?.dialog.hide();
          },
        }) as unknown as { dialog: { hide: () => void; fields_dict: Record<string, { get_value: () => unknown }> } };
      });

      expect(await screen.findByText('Select Quotation')).toBeTruthy();
      expect(await screen.findByText('SAL-QTN-2026-00001')).toBeTruthy();
      // Must NOT treat array index "0" as a fieldname or render "[object Object]"
      expect(screen.queryByText('[object Object]')).toBeNull();
      expect(dlgRef.current?.dialog.fields_dict.party_name?.get_value()).toBe('Acme Corp');

      expect(mockGetList).toHaveBeenCalledWith(
        expect.objectContaining({
          doctype: 'Quotation',
          fields: expect.arrayContaining(['name', 'party_name']),
          filters: expect.arrayContaining([
            ['company', '=', 'vyogo tech'],
            ['docstatus', '=', 1],
            ['party_name', '=', 'Acme Corp'],
          ]),
        }),
      );
      const queriedFields = (mockGetList.mock.calls[0]?.[0] as { fields?: string[] })?.fields ?? [];
      expect(queriedFields).not.toContain('0');

      fireEvent.click(screen.getByText('SAL-QTN-2026-00001'));
      fireEvent.click(screen.getByRole('button', { name: 'Get Items' }));

      await waitFor(() => {
        expect(received).toEqual([
          {
            selections: ['SAL-QTN-2026-00001'],
            args: { party_name: 'Acme Corp' },
          },
        ]);
      });
    });

    it('supports Create -> Payment flow (frm.page.*, frappe.model.sync cross-doctype staging, open_mapped_doc)', async () => {
      ensureDeskRuntimeInstalled();
      const frappe = getOrCreateFrappeRuntime();
      applyBootPayload({
        user: {
          name: 'Administrator',
          roles: ['System Manager'],
          can_create: ['Payment Entry', 'Sales Invoice', 'Payment Request'],
        },
      });
      expect(frappe.boot.user?.in_create).toContain('Payment Request');

      const navigated: string[] = [];
      setScriptRouterNavigate((to) => navigated.push(to));

      try {
        const meta: DocTypeMeta = {
          name: 'Sales Invoice',
          module: 'Accounts',
          fields: [
            { fieldname: 'customer', fieldtype: 'Link', label: 'Customer', options: 'Customer' },
            { fieldname: 'outstanding_amount', fieldtype: 'Currency', label: 'Outstanding' },
            { fieldname: 'items', fieldtype: 'Table', label: 'Items', options: 'Sales Invoice Item' },
          ],
        };
        const doc: Document = {
          doctype: 'Sales Invoice',
          name: 'ACC-SINV-2026-00001',
          docstatus: 1,
          customer: 'Acme Corp',
          outstanding_amount: 5000,
          items: [{ doctype: 'Sales Invoice Item', name: 'row-1', __checked: 1 }],
        };
        const store = createFormStore(doc);
        const controller = createFormController(store, meta, false, createFrappeClient(''));
        const frm = createDeskFrmAdapter(controller, store);

        // Mirrors sales_invoice.js:98-118 — must not throw on set_inner_btn_group_as_primary or dashboard helpers
        expect(() => {
          frm.add_custom_button('Payment', () => undefined, 'Create');
          frm.page.set_inner_btn_group_as_primary('Create');
          frm.add_custom_button('Return / Credit Note', () => undefined, 'Create');
          frm.page.set_indicator('Unpaid', 'orange');
          frm.page.clear_indicator();
          frm.page.hide_icon_group();
          frm.page.clear_menu();
          frm.dashboard.add_progress('Paid', 0);
          frm.dashboard.add_section('<div/>');
          frm.dashboard.show();
          frm.dashboard.hide();
        }).not.toThrow();
        expect(frm.get_selected()).toEqual({ items: ['row-1'] });

        // Mirrors erpnext transaction.js:2844-2856 make_payment_entry -> frappe.model.sync -> frappe.set_route
        const synced = frappe.model.sync({
          doctype: 'Payment Entry',
          name: null,
          __islocal: 1,
          payment_type: 'Receive',
          party_type: 'Customer',
          party: 'Acme Corp',
          paid_amount: 5000,
          references: [
            {
              doctype: 'Payment Entry Reference',
              name: null,
              reference_doctype: 'Sales Invoice',
              reference_name: 'ACC-SINV-2026-00001',
              allocated_amount: 5000,
            },
          ],
        });
        expect(synced).toHaveLength(1);
        const peName = String(synced[0].name);
        expect(peName.startsWith('new-payment_entry-')).toBe(true);

        // StrictMode-safe: repeated consumePendingMappedDoc calls return full cloned doc until cleared on save
        const staged1 = consumePendingMappedDoc('Payment Entry', peName);
        const staged2 = consumePendingMappedDoc('Payment Entry', peName);
        expect(staged1?.party).toBe('Acme Corp');
        expect((staged1?.references as Array<Record<string, unknown>>)?.[0]?.reference_name).toBe('ACC-SINV-2026-00001');
        expect(staged2?.party).toBe('Acme Corp');

        frappe.set_route('Form', 'Payment Entry', peName);
        expect(navigated[0]).toBe(`/doctype/Payment%20Entry/${encodeURIComponent(peName)}`);

        clearPendingMappedDoc('Payment Entry', peName);

        // Verify frappe.model.open_mapped_doc alias (used 86x across ERPNext/HRMS)
        mockCall.mockResolvedValueOnce({
          doctype: 'Sales Invoice',
          name: null,
          __islocal: 1,
          is_return: 1,
          return_against: 'ACC-SINV-2026-00001',
          customer: 'Acme Corp',
        });
        await frappe.model.open_mapped_doc({
          method: 'erpnext.accounts.doctype.sales_invoice.sales_invoice.make_sales_return',
          frm,
        });
        expect(mockCall).toHaveBeenCalledWith(
          'frappe.model.mapper.make_mapped_doc',
          expect.objectContaining({
            method: 'erpnext.accounts.doctype.sales_invoice.sales_invoice.make_sales_return',
            source_name: 'ACC-SINV-2026-00001',
          }),
        );
        expect(navigated[1]).toMatch(/^\/doctype\/Sales%20Invoice\/new-sales_invoice-/);

        frm.dispose();
      } finally {
        setScriptRouterNavigate(null);
      }
    });

    it('fails closed as Guest instead of Administrator when session user is unset or desk runtime resets', () => {
      ensureDeskRuntimeInstalled();
      const frappe = getOrCreateFrappeRuntime();

      setScriptSessionUser(null);
      expect(getScriptSessionUser()).toBe('Guest');

      applyBootPayload({
        user: {
          name: 'Administrator',
          roles: ['System Manager'],
        },
      });
      expect(frappe.user.has_role('System Manager')).toBe(true);

      resetDeskRuntime();
      expect(frappe.session.user).toBe('Guest');
      expect(frappe.user.name).toBe('Guest');
      expect(frappe.user.has_role('System Manager')).toBe(false);
    });
  });
});
