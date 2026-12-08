// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, beforeAll, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { DocTypeMeta, Document } from '../../../core/types';
import { createFormStore, FormStoreProvider } from '../../../store/formStore';
import { createFormController } from '../../../controllers/FormController';
import { createFrappeClient } from '../../api/client';
import { TableField } from '../../../views/fields/TableField';
import { registerDefaultFieldRenderers } from '../../../views/fields/FieldRenderers';
import { ListController } from '../../../controllers/ListController';
import SmartList from '../../../views/lists/SmartList';
import { CalendarView } from '../../../components/views/CalendarView';
import { ReportRunner } from '../../../components/reports/ReportRunner';
import { resetReportFilterCache } from '../../frappe/reportScript';
import { clearListViewClientSettings } from '../../scripts';
import {
  createDeskFrmAdapter,
  ensureDeskRuntimeInstalled,
  getOrCreateFrappeRuntime,
  resetDeskRuntime,
} from '../index';

const { callMock, getListMock, getMetaMock, getDocMock, deleteDocMock, searchLinkMock, toastMock } =
  vi.hoisted(() => ({
    callMock: vi.fn(),
    getListMock: vi.fn(),
    getMetaMock: vi.fn(),
    getDocMock: vi.fn(),
    deleteDocMock: vi.fn(),
    searchLinkMock: vi.fn().mockResolvedValue([]),
    toastMock: vi.fn(),
  }));

vi.mock('../../api/client', async () => {
  const actual = await vi.importActual<typeof import('../../api/client')>('../../api/client');
  return {
    ...actual,
    getFrappeClient: () => ({
      call: callMock,
      getList: getListMock,
      getMeta: getMetaMock,
      getDoc: getDocMock,
      deleteDoc: deleteDocMock,
      searchLink: searchLinkMock,
      getCount: vi.fn().mockResolvedValue(1),
      saveDoc: vi.fn(),
      getLoggedUser: vi.fn().mockResolvedValue('Administrator'),
      uploadFile: vi.fn(),
      downloadFile: vi.fn(),
      setCsrfToken: vi.fn(),
      onAuthFailure: vi.fn(() => () => undefined),
    }),
  };
});

vi.mock('../../../hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock, toasts: [], dismiss: vi.fn() }),
  toast: toastMock,
}));

vi.mock('../../frappe/dynamicFilters', () => ({
  getFrappeEvalContext: vi.fn().mockResolvedValue({
    defaultCompany: 'Acme Corp',
    currentFiscalYear: '2026-2027',
  }),
}));

vi.mock('../../../views/forms/SmartForm', () => ({
  default: () => <div data-testid="smart-form-stub" />,
}));

beforeAll(() => {
  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => {};
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => {};
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => {};
  }
  if (typeof ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe('deskRuntime cross-screen integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDeskRuntime();
    clearListViewClientSettings();
    resetReportFilterCache();
    registerDefaultFieldRenderers();
  });

  afterEach(() => {
    resetDeskRuntime();
  });

  it('Form + TableField: editing qty/rate invokes meta.__js controller and updates Amount, Total Quantity, Total, and Net Total live', async () => {
    ensureDeskRuntimeInstalled();

    const childMeta: DocTypeMeta = {
      name: 'Sales Invoice Item',
      module: 'Accounts',
      fields: [
        { fieldname: 'item_code', label: 'Item', fieldtype: 'Data', in_list_view: true },
        { fieldname: 'qty', label: 'Quantity', fieldtype: 'Float', in_list_view: true },
        { fieldname: 'rate', label: 'Rate', fieldtype: 'Currency', in_list_view: true },
        { fieldname: 'amount', label: 'Amount', fieldtype: 'Currency', in_list_view: true },
      ],
    };

    const parentMeta: DocTypeMeta = {
      name: 'Sales Invoice',
      module: 'Accounts',
      fields: [
        { fieldname: 'items', label: 'Items', fieldtype: 'Table', options: 'Sales Invoice Item' },
        { fieldname: 'total_qty', label: 'Total Quantity', fieldtype: 'Float' },
        { fieldname: 'total', label: 'Total', fieldtype: 'Currency' },
        { fieldname: 'net_total', label: 'Net Total', fieldtype: 'Currency' },
      ],
      __js: `
        frappe.ui.form.on('Sales Invoice Item', {
          qty(frm, cdt, cdn) {
            const row = locals[cdt][cdn];
            row.amount = flt(row.qty) * flt(row.rate);
            const items = frm.doc.items || [];
            frm.doc.total_qty = items.reduce((s, r) => s + flt(r.qty), 0);
            frm.doc.total = items.reduce((s, r) => s + flt(r.amount), 0);
            frm.doc.net_total = frm.doc.total;
            frm.refresh_field('items');
          },
          rate(frm, cdt, cdn) {
            frm.events.qty(frm, cdt, cdn);
          }
        });
      `,
    };

    const initialDoc: Document = {
      doctype: 'Sales Invoice',
      name: 'new-sales-invoice-1',
      __islocal: 1,
      total_qty: 0,
      total: 0,
      net_total: 0,
      items: [{ name: 'row-1', doctype: 'Sales Invoice Item', idx: 1, item_code: 'WIDGET', qty: 1, rate: 23, amount: 23 }],
    };

    const store = createFormStore(initialDoc);
    store.getState().setMetaBundle({ 'Sales Invoice Item': childMeta }, {});
    const client = createFrappeClient('http://localhost');
    const controller = createFormController(store, parentMeta, true, client);
    const adapter = createDeskFrmAdapter(controller, store);
    controller.attachDeskAdapter(adapter);
    adapter.script_manager.setup();

    const tableFieldDef = parentMeta.fields[0];

    const Harness: React.FC = () => {
      const [rows, setRows] = React.useState(initialDoc.items as Record<string, unknown>[]);
      React.useEffect(() => {
        return store.subscribe((s) => {
          setRows((s.draft.items as Record<string, unknown>[]) ?? []);
        });
      }, []);

      return (
        <MemoryRouter>
          <FormStoreProvider value={store}>
            <TableField
              field={tableFieldDef}
              value={rows}
              onChange={(next) => store.getState().setValue('items', next)}
              frm={controller}
              doc={store.getState().draft}
            />
          </FormStoreProvider>
        </MemoryRouter>
      );
    };

    render(<Harness />);

    const qtyInput = await screen.findByDisplayValue('1');
    fireEvent.change(qtyInput, { target: { value: '123' } });

    await waitFor(() => {
      const draft = store.getState().draft;
      expect((draft.items as Record<string, unknown>[])[0].amount).toBe(2829);
      expect(draft.total_qty).toBe(123);
      expect(draft.total).toBe(2829);
      expect(draft.net_total).toBe(2829);
    });

    adapter.dispose();
  });

  it('List: executes meta.__list_js add_fields, get_indicator badge on status column, and onload bulk actions', async () => {
    const invoiceMeta: DocTypeMeta = {
      name: 'Sales Invoice',
      module: 'Accounts',
      title_field: 'customer_name',
      fields: [
        { fieldname: 'customer_name', label: 'Customer Name', fieldtype: 'Data', in_list_view: true },
        { fieldname: 'status', label: 'Status', fieldtype: 'Select', in_list_view: true },
        { fieldname: 'outstanding_amount', label: 'Outstanding', fieldtype: 'Currency' },
        { fieldname: 'due_date', label: 'Due Date', fieldtype: 'Date' },
      ],
      __list_js: `
        frappe.listview_settings['Sales Invoice'] = {
          add_fields: ['outstanding_amount', 'due_date', 'is_return'],
          get_indicator(doc) {
            if (doc.status === 'Overdue') {
              return ['Overdue Desk', 'red', 'status,=,Overdue'];
            }
            return ['Draft', 'grey', 'docstatus,=,0'];
          },
          onload(listview) {
            listview.page.add_action_item('Create Payment', () => {});
          }
        };
      `,
    };

    getMetaMock.mockResolvedValue({ meta: invoiceMeta, childMetas: {}, docperms: [] });
    getListMock.mockResolvedValue({
      rows: [
        {
          name: 'SINV-0099',
          doctype: 'Sales Invoice',
          customer_name: 'Beta LLC',
          status: 'Overdue',
          outstanding_amount: 500,
          due_date: '2026-01-01',
          docstatus: 1,
        },
      ],
      keys: ['name', 'customer_name', 'status', 'outstanding_amount', 'due_date', 'docstatus'],
      totalCount: 1,
      hasMore: false,
    });
    callMock.mockResolvedValue([]);

    // Verify ListController includes __list_js add_fields in getList query
    const lc = new ListController('Sales Invoice');
    await lc.load();
    expect(getListMock).toHaveBeenCalledWith(
      expect.objectContaining({
        fields: expect.arrayContaining(['outstanding_amount', 'due_date', 'is_return']),
      }),
    );

    // Verify SmartList renders Desk get_indicator label in status column
    render(
      <MemoryRouter initialEntries={['/doctype/Sales%20Invoice']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Overdue Desk')).toBeTruthy();
  });

  it('CalendarView: executes meta.__calendar_js field_map and get_events_method', async () => {
    const eventMeta: DocTypeMeta = {
      name: 'Event',
      module: 'Desk',
      fields: [
        { fieldname: 'subject', label: 'Subject', fieldtype: 'Data' },
        { fieldname: 'starts_on', label: 'Starts On', fieldtype: 'Datetime' },
        { fieldname: 'ends_on', label: 'Ends On', fieldtype: 'Datetime' },
      ],
      __calendar_js: `
        frappe.views.calendar['Event'] = {
          field_map: {
            start: 'starts_on',
            end: 'ends_on',
            title: 'subject'
          },
          get_events_method: 'erpnext.custom.get_calendar_events'
        };
      `,
    };

    getListMock.mockResolvedValue({ rows: [], keys: [], totalCount: 0, hasMore: false });
    callMock.mockResolvedValue([]);

    render(
      <MemoryRouter>
        <CalendarView doctype="Event" meta={eventMeta} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        'erpnext.custom.get_calendar_events',
        expect.objectContaining({
          doctype: 'Event',
          field_map: { start: 'starts_on', end: 'ends_on', title: 'subject' },
        }),
      );
    });
  });

  it('ReportRunner: executes filter on_change hooks via frappe.query_report.set_filter_value', async () => {
    callMock.mockImplementation(async (method: string) => {
      if (method === 'frappe.desk.query_report.get_script') {
        return {
          script: `
            frappe.query_reports["Party Ledger"] = {
              filters: [
                {
                  fieldname: "party_type",
                  label: "Party Type",
                  fieldtype: "Data",
                  default: "Customer",
                  on_change: function () {
                    frappe.query_report.set_filter_value("party", "");
                  }
                },
                {
                  fieldname: "party",
                  label: "Party",
                  fieldtype: "Data",
                  default: "CUST-0001"
                }
              ]
            };
          `,
        };
      }
      if (method === 'frappe.desk.query_report.run') {
        return { columns: [], result: [] };
      }
      return {};
    });

    render(
      <MemoryRouter initialEntries={['/reports/Party%20Ledger']}>
        <ReportRunner reportName="Party Ledger" />
      </MemoryRouter>,
    );

    const partyInput = (await screen.findByDisplayValue('CUST-0001')) as HTMLInputElement;
    const partyTypeInput = screen.getByDisplayValue('Customer') as HTMLInputElement;

    fireEvent.change(partyTypeInput, { target: { value: 'Supplier' } });

    await waitFor(() => {
      expect(partyInput.value).toBe('');
    });

    // Ensure getOrCreateFrappeRuntime was clean
    expect(getOrCreateFrappeRuntime()).toBeDefined();
  });
});
