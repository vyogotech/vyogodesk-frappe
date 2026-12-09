// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import SmartList from '../SmartList';
import { EventBus } from '../../../core/eventbus/EventBus';
import { formatIsoDate } from '../../../components/ui/date-picker';
import type { DocTypeMeta, FrappeFilter } from '../../../core/types';
import type { FrappeClient } from '../../../lib/api/client';

const { callMock, getListMock, getMetaMock, getDocMock, deleteDocMock, toastMock } = vi.hoisted(() => ({
  callMock: vi.fn<FrappeClient['call']>(),
  getListMock: vi.fn<FrappeClient['getList']>(),
  getMetaMock: vi.fn<FrappeClient['getMeta']>(),
  getDocMock: vi.fn<FrappeClient['getDoc']>(),
  deleteDocMock: vi.fn<FrappeClient['deleteDoc']>(),
  toastMock: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: callMock,
    getList: getListMock,
    getMeta: getMetaMock,
    getDoc: getDocMock,
    deleteDoc: deleteDocMock,
  }),
}));

vi.mock('../../../hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock, toasts: [], dismiss: vi.fn() }),
  toast: toastMock,
}));

vi.mock('../../forms/SmartForm', () => ({
  default: ({ doctype, name }: { doctype: string; name?: string }) => (
    <div data-testid="smart-form-stub">
      SmartForm:{doctype}:{name ?? 'new'}
    </div>
  ),
}));

beforeAll(() => {
  // Radix Select / Popover / DropdownMenu pointer & scroll polyfills for jsdom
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
});

const SALES_INVOICE_META: DocTypeMeta = {
  name: 'Sales Invoice',
  module: 'Accounts',
  title_field: 'customer_name',
  is_submittable: true,
  fields: [
    {
      fieldname: 'customer_name',
      fieldtype: 'Data',
      label: 'Customer Name',
      in_list_view: true,
      in_standard_filter: true,
    },
    {
      fieldname: 'posting_date',
      fieldtype: 'Date',
      label: 'Posting Date',
      in_list_view: true,
      in_standard_filter: true,
    },
    {
      fieldname: 'due_date',
      fieldtype: 'Date',
      label: 'Due Date',
    },
    {
      fieldname: 'status',
      fieldtype: 'Select',
      label: 'Status',
      options: 'Draft\nUnpaid\nPaid',
      in_list_view: true,
      in_standard_filter: true,
    },
    {
      fieldname: 'is_return',
      fieldtype: 'Check',
      label: 'Is Return',
    },
  ],
  states: [
    { title: 'Draft', color: 'gray' },
    { title: 'Unpaid', color: 'orange' },
    { title: 'Paid', color: 'green' },
  ],
};

const NOTE_META: DocTypeMeta = {
  name: 'Note',
  module: 'Desk',
  title_field: 'title',
  is_submittable: false,
  fields: [
    { fieldname: 'title', fieldtype: 'Data', label: 'Title', in_list_view: true },
    { fieldname: 'public', fieldtype: 'Check', label: 'Public' },
  ],
};

function currentMonthDate(day: number): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

beforeEach(() => {
  vi.clearAllMocks();

  getMetaMock.mockImplementation(async (doctype: string) => {
    if (doctype === 'Note') {
      return { meta: NOTE_META, childMetas: {}, docperms: [] };
    }
    return { meta: SALES_INVOICE_META, childMetas: {}, docperms: [] };
  });

  getListMock.mockImplementation(async (args) => {
    if (args.doctype === 'Calendar View') {
      return { rows: [], keys: [], totalCount: 0, hasMore: false };
    }
    if (args.doctype === 'Note') {
      return {
        rows: [{ name: 'NOTE-001', title: 'Standup Notes', public: 1, docstatus: 0 }],
        keys: ['name', 'title', 'public', 'docstatus'],
        totalCount: 1,
        hasMore: false,
      };
    }
    return {
      rows: [
        {
          name: 'SINV-001',
          customer_name: 'Acme Corp',
          posting_date: currentMonthDate(10),
          status: 'Unpaid',
          docstatus: 1,
          modified: '2026-12-08 10:00:00',
        },
        {
          name: 'SINV-002',
          customer_name: 'Globex LLC',
          posting_date: currentMonthDate(15),
          status: 'Paid',
          docstatus: 1,
          modified: '2026-12-08 11:00:00',
        },
      ],
      keys: ['name', 'customer_name', 'posting_date', 'status', 'docstatus', 'modified'],
      totalCount: 2,
      hasMore: false,
    };
  });

  callMock.mockImplementation(async (method: string) => {
    if (method === 'frappe.desk.listview.get_list_settings') {
      return {};
    }
    if (method === 'frappe.desk.doctype.kanban_board.kanban_board.get_kanban_boards') {
      return [];
    }
    if (method === 'frappe.desk.calendar.get_events') {
      return [
        {
          name: 'SINV-001',
          customer_name: 'Acme Corp',
          posting_date: currentMonthDate(10),
          due_date: currentMonthDate(12),
          status: 'Unpaid',
        },
      ];
    }
    return [];
  });

  getDocMock.mockRejectedValue(new Error('getDoc not mocked for this test'));
});

describe('SmartList Views & Server-Side Filters', () => {
  it('switches between List, Kanban, and Calendar views and propagates active filters to each view', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/doctype/Sales Invoice']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    // Starts in List view with records loaded
    expect(await screen.findByText('SINV-001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');

    // Apply a Drafts filter so we verify active filters propagate into Kanban and Calendar
    await user.click(screen.getByRole('tab', { name: 'Drafts' }));
    await waitFor(() => {
      const lastCall = getListMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.filters).toEqual([['docstatus', '=', 0]]);
    });

    // Switch to Kanban view — renders Kanban columns & passes active filters to getList
    getListMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'Kanban' }));
    expect(screen.getByRole('button', { name: 'Kanban' })).toHaveAttribute('aria-pressed', 'true');

    await waitFor(() => {
      expect(document.querySelector('[data-kanban-column="Unpaid"]')).not.toBeNull();
    });
    const kanbanGetList = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Sales Invoice');
    expect(kanbanGetList?.[0].filters).toEqual([['docstatus', '=', 0]]);

    // Clicking a Kanban card opens the shared split-view Sheet
    await user.click(await screen.findByRole('button', { name: 'Acme Corp' }));
    expect(await screen.findByTestId('smart-form-stub')).toHaveTextContent(
      'SmartForm:Sales Invoice:SINV-001'
    );
    await user.keyboard('{Escape}');

    // Switch to Calendar view — renders CalendarView & passes active filters to get_events
    callMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    expect(screen.getByRole('button', { name: 'Calendar' })).toHaveAttribute('aria-pressed', 'true');

    expect(await screen.findByText('Acme Corp')).toBeInTheDocument();
    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        'frappe.desk.calendar.get_events',
        expect.objectContaining({
          doctype: 'Sales Invoice',
          filters: [['docstatus', '=', 0]],
        })
      );
    });

    // Switch back to List view — table renders intact
    await user.click(screen.getByRole('button', { name: 'List' }));
    expect(await screen.findByText('Page 1 of 1')).toBeInTheDocument();
  });

  it('applies Today preset on DateRangePicker, sends posting_date between filter, and shows removable chip', async () => {
    const user = userEvent.setup();
    const today = formatIsoDate(new Date());

    render(
      <MemoryRouter initialEntries={['/doctype/Sales Invoice']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('SINV-001')).toBeInTheDocument();

    // Open toolbar DateRangePicker targeting primary date field (`posting_date`)
    const rangeTrigger = await screen.findByRole('button', { name: 'Posting Date range' });
    await user.click(rangeTrigger);

    // Click "Today" preset
    await user.click(await screen.findByRole('button', { name: 'Today' }));

    await waitFor(() => {
      const matchingCall = getListMock.mock.calls.find(([arg]) => {
        if (arg.doctype !== 'Sales Invoice' || !Array.isArray(arg.filters)) return false;
        return (arg.filters as FrappeFilter[]).some(
          (f) =>
            f[0] === 'posting_date' &&
            f[1] === 'between' &&
            Array.isArray(f[2]) &&
            f[2][0] === today &&
            f[2][1] === today
        );
      });
      expect(matchingCall).toBeDefined();
    });

    // Active filter chip appears with field label, operator, formatted range, and remove button
    const activeFiltersBar = screen.getByLabelText('Active filters');
    expect(within(activeFiltersBar).getByText('Posting Date')).toBeInTheDocument();
    expect(within(activeFiltersBar).getByText('between')).toBeInTheDocument();

    // Remove the chip — resets filters on server
    getListMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'Remove Posting Date filter' }));

    await waitFor(() => {
      expect(screen.queryByLabelText('Active filters')).not.toBeInTheDocument();
      const reloadCall = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Sales Invoice');
      expect(reloadCall?.[0].filters).toBeUndefined();
    });
  });

  it('adds a Select field filter via Filter popover and resets to [] on Clear all', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/doctype/Sales Invoice']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('SINV-001')).toBeInTheDocument();

    // Open Filter popover
    await user.click(screen.getByRole('button', { name: 'Filter' }));

    // Select the `Status` field (Select fieldtype)
    await user.click(await screen.findByRole('combobox', { name: 'Filter field' }));
    await user.click(await screen.findByRole('option', { name: 'Status' }));

    // Select `Paid` from the Select value dropdown
    await user.click(screen.getByRole('combobox', { name: 'Filter value' }));
    await user.click(await screen.findByRole('option', { name: 'Paid' }));

    // Click Apply Filter
    getListMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'Apply Filter' }));

    await waitFor(() => {
      const filteredCall = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Sales Invoice');
      expect(filteredCall?.[0].filters).toEqual([['status', '=', 'Paid']]);
    });

    const activeFiltersBar = screen.getByLabelText('Active filters');
    expect(within(activeFiltersBar).getByText('Status')).toBeInTheDocument();
    expect(within(activeFiltersBar).getByText('Paid')).toBeInTheDocument();

    // Click "Clear all" -> resets filters to [] (sends undefined filters to getList)
    getListMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'Clear all' }));

    await waitFor(() => {
      expect(screen.queryByLabelText('Active filters')).not.toBeInTheDocument();
      const clearedCall = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Sales Invoice');
      expect(clearedCall?.[0].filters).toBeUndefined();
    });
  });

  it('filters by docstatus = 0 / 1 / 2 via Drafts, Submitted, and Cancelled tabs on submittable DocTypes and hides stub tabs on non-submittable DocTypes', async () => {
    const user = userEvent.setup();

    const { unmount } = render(
      <MemoryRouter initialEntries={['/doctype/Sales Invoice']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('SINV-001')).toBeInTheDocument();

    // All four submittable tabs are rendered and enabled
    const allTab = screen.getByRole('tab', { name: 'All' });
    const draftsTab = screen.getByRole('tab', { name: 'Drafts' });
    const submittedTab = screen.getByRole('tab', { name: 'Submitted' });
    const cancelledTab = screen.getByRole('tab', { name: 'Cancelled' });
    expect(draftsTab).not.toBeDisabled();
    expect(submittedTab).not.toBeDisabled();
    expect(cancelledTab).not.toBeDisabled();

    // Click Drafts -> docstatus = 0
    getListMock.mockClear();
    await user.click(draftsTab);
    await waitFor(() => {
      const call = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Sales Invoice');
      expect(call?.[0].filters).toEqual([['docstatus', '=', 0]]);
    });

    // Click Submitted -> replaces with docstatus = 1
    getListMock.mockClear();
    await user.click(submittedTab);
    await waitFor(() => {
      const call = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Sales Invoice');
      expect(call?.[0].filters).toEqual([['docstatus', '=', 1]]);
    });

    // Click Cancelled -> replaces with docstatus = 2
    getListMock.mockClear();
    await user.click(cancelledTab);
    await waitFor(() => {
      const call = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Sales Invoice');
      expect(call?.[0].filters).toEqual([['docstatus', '=', 2]]);
    });

    // Click All -> clears docstatus filter
    getListMock.mockClear();
    await user.click(allTab);
    await waitFor(() => {
      const call = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Sales Invoice');
      expect(call?.[0].filters).toBeUndefined();
    });

    unmount();

    // Non-submittable DocType (`Note`) renders cleanly without disabled stub tabs
    render(
      <MemoryRouter initialEntries={['/doctype/Note']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('NOTE-001')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Drafts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Submitted' })).not.toBeInTheDocument();
  });

  it('opens directly in Kanban or Calendar view when initialView prop is passed', async () => {
    const kanbanRender = render(
      <MemoryRouter initialEntries={['/doctype/Sales Invoice/kanban']}>
        <Routes>
          <Route
            path="/doctype/:doctype/kanban"
            element={<SmartList initialView="kanban" />}
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Kanban' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      expect(document.querySelector('[data-kanban-column="Unpaid"]')).not.toBeNull();
      expect(document.querySelector('[data-kanban-column="Paid"]')).not.toBeNull();
    });
    expect(await screen.findByText('Acme Corp')).toBeInTheDocument();
    kanbanRender.unmount();

    render(
      <MemoryRouter initialEntries={['/doctype/Sales Invoice/calendar']}>
        <Routes>
          <Route
            path="/doctype/:doctype/calendar"
            element={<SmartList initialView="calendar" />}
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Calendar' })).toHaveAttribute('aria-pressed', 'true');
    expect(
      await screen.findByRole('combobox', { name: /calendar view or date field/i })
    ).toBeInTheDocument();
    expect(await screen.findByText('Acme Corp')).toBeInTheDocument();
  });

  it('resets active filters when switching to a different doctype', async () => {
    const user = userEvent.setup();

    const { rerender } = render(
      <MemoryRouter>
        <SmartList doctype="Sales Invoice" />
      </MemoryRouter>
    );

    expect(await screen.findByText('SINV-001')).toBeInTheDocument();

    // Apply Drafts filter on Sales Invoice
    await user.click(screen.getByRole('tab', { name: 'Drafts' }));
    expect(await screen.findByLabelText('Active filters')).toBeInTheDocument();

    // Switch to Note DocType — active filters must reset cleanly
    getListMock.mockClear();
    rerender(
      <MemoryRouter>
        <SmartList doctype="Note" />
      </MemoryRouter>
    );

    expect(await screen.findByText('NOTE-001')).toBeInTheDocument();
    expect(screen.queryByLabelText('Active filters')).not.toBeInTheDocument();
    const noteListCall = getListMock.mock.calls.find(([arg]) => arg.doctype === 'Note');
    expect(noteListCall?.[0].filters).toBeUndefined();
  });

  it('reads ?view=kanban query parameter when initialView is omitted and supports Check filter coercion', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/doctype/Sales Invoice?view=kanban']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Kanban' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      expect(document.querySelector('[data-kanban-column="Unpaid"]')).not.toBeNull();
    });

    // Apply Check filter (`Is Return = Yes` -> coerces to numeric `1`)
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(await screen.findByRole('combobox', { name: 'Filter field' }));
    await user.click(await screen.findByRole('option', { name: 'Is Return' }));

    getListMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'Apply Filter' }));

    await waitFor(() => {
      const kanbanCall = getListMock.mock.calls.find(
        ([arg]) =>
          arg.doctype === 'Sales Invoice' &&
          Array.isArray(arg.filters) &&
          (arg.filters as FrappeFilter[]).some(
            (f) => f[0] === 'is_return' && f[1] === '=' && f[2] === 1
          )
      );
      expect(kanbanCall).toBeDefined();
    });

    const activeFiltersBar = screen.getByLabelText('Active filters');
    expect(within(activeFiltersBar).getByText('Is Return')).toBeInTheDocument();
    expect(within(activeFiltersBar).getByText('Yes')).toBeInTheDocument();
  });

  it('hides New <DocType> buttons when meta.in_create is set (e.g. read-only Virtual DocTypes)', async () => {
    getMetaMock.mockResolvedValue({
      meta: {
        name: 'Bulk Transaction Log',
        module: 'Bulk Transaction',
        is_virtual: 1,
        in_create: 1,
        fields: [{ fieldname: 'date', label: 'Date', fieldtype: 'Date', in_list_view: true }],
      },
      childMetas: {},
      docperms: [],
    });
    getListMock.mockResolvedValue({
      rows: [],
      keys: [],
      totalCount: null,
      hasMore: false,
    });

    render(
      <MemoryRouter initialEntries={['/doctype/Bulk Transaction Log']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('No bulk transaction log records found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New Bulk Transaction Log/i })).not.toBeInTheDocument();
    expect(screen.getByText('No records are available yet.')).toBeInTheDocument();
  });

  it('automatically refreshes SmartList rows and count when a new record is saved via EventBus', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/Sales Invoice']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('SINV-001')).toBeInTheDocument();
    expect(screen.queryByText('SINV-099')).not.toBeInTheDocument();

    getListMock.mockResolvedValueOnce({
      rows: [
        {
          name: 'SINV-099',
          doctype: 'Sales Invoice',
          customer_name: 'Fresh Customer',
          posting_date: '2026-03-10',
          status: 'Draft',
          docstatus: 0,
        },
        {
          name: 'SINV-001',
          doctype: 'Sales Invoice',
          customer_name: 'Acme Corp',
          posting_date: '2026-02-15',
          status: 'Unpaid',
          docstatus: 1,
        },
      ],
      keys: ['name', 'customer_name', 'posting_date', 'status', 'docstatus'],
      totalCount: 2,
      hasMore: false,
    });

    EventBus.emit('doc:saved', {
      doctype: 'Sales Invoice',
      name: 'SINV-099',
      doc: { name: 'SINV-099', doctype: 'Sales Invoice' },
    });

    expect(await screen.findByText('SINV-099')).toBeInTheDocument();
    expect(screen.getByText('Fresh Customer')).toBeInTheDocument();
    expect(screen.getByText('2 records')).toBeInTheDocument();
  });
});
