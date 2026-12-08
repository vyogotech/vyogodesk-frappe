// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { CalendarView } from '../CalendarView';
import { KanbanView } from '../KanbanView';
import type { DocTypeMeta, Document, FrappeFilter } from '../../../core/types';
import type { FrappeClient } from '../../../lib/api/client';

const { callMock, getListMock, getMetaMock, getDocMock, toastMock } = vi.hoisted(() => ({
  callMock: vi.fn<FrappeClient['call']>(),
  getListMock: vi.fn<FrappeClient['getList']>(),
  getMetaMock: vi.fn<FrappeClient['getMeta']>(),
  getDocMock: vi.fn<FrappeClient['getDoc']>(),
  toastMock: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: callMock,
    getList: getListMock,
    getMeta: getMetaMock,
    getDoc: getDocMock,
  }),
}));

vi.mock('../../../hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock, toasts: [], dismiss: vi.fn() }),
  toast: toastMock,
}));

beforeAll(() => {
  // Radix Select / DropdownMenu pointer & scroll polyfills for jsdom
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

beforeEach(() => {
  vi.clearAllMocks();
  getMetaMock.mockRejectedValue(new Error('getMeta not mocked for this test'));
  getDocMock.mockRejectedValue(new Error('getDoc not mocked for this test'));
  getListMock.mockResolvedValue({ rows: [], keys: [], totalCount: 0, hasMore: false });
  callMock.mockResolvedValue([]);
});

function currentMonthDate(day: number): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function currentMonthDayButtonLabel(day: number): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), day).toLocaleDateString();
}

const SALES_INVOICE_META: DocTypeMeta = {
  name: 'Sales Invoice',
  module: 'Accounts',
  title_field: 'customer_name',
  fields: [
    { fieldname: 'customer_name', fieldtype: 'Data', label: 'Customer Name' },
    { fieldname: 'posting_date', fieldtype: 'Date', label: 'Posting Date' },
    { fieldname: 'due_date', fieldtype: 'Date', label: 'Due Date' },
    { fieldname: 'status', fieldtype: 'Select', label: 'Status', options: 'Draft\nUnpaid\nPaid' },
  ],
  states: [
    { title: 'Paid', color: 'green' },
    { title: 'Unpaid', color: 'orange' },
  ],
};

const TASK_META: DocTypeMeta = {
  name: 'Task',
  module: 'Projects',
  title_field: 'subject',
  is_submittable: true,
  fields: [
    { fieldname: 'subject', fieldtype: 'Data', label: 'Subject' },
    {
      fieldname: 'status',
      fieldtype: 'Select',
      label: 'Status',
      options: '\nOpen\nWorking\nCompleted',
    },
    {
      fieldname: 'priority',
      fieldtype: 'Select',
      label: 'Priority',
      options: 'Low\nMedium\nHigh',
    },
  ],
  states: [
    { title: 'Open', color: 'blue' },
    { title: 'Working', color: 'orange' },
    { title: 'Completed', color: 'green' },
  ],
};

// ============================================================================
// CalendarView Tests
// ============================================================================

describe('CalendarView', () => {
  it('fetches events via frappe.desk.calendar.get_events using meta date pair & title_field and renders subject, subtitle, date range, and status badge', async () => {
    const start1 = currentMonthDate(10);
    const end1 = currentMonthDate(14);
    const start2 = currentMonthDate(20);

    callMock.mockImplementation((method: string) => {
      if (method === 'frappe.desk.calendar.get_events') {
        return Promise.resolve([
          {
            name: 'SINV-001',
            customer_name: 'Acme Industries',
            posting_date: start1,
            due_date: end1,
            status: 'Unpaid',
          },
          {
            name: 'SINV-002',
            customer_name: 'Globex Corp',
            posting_date: start2,
            due_date: start2,
            status: 'Paid',
          },
        ]);
      }
      return Promise.resolve([]);
    });

    render(
      <MemoryRouter>
        <CalendarView doctype="Sales Invoice" meta={SALES_INVOICE_META} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Acme Industries')).toBeInTheDocument();
    expect(screen.getByText('SINV-001')).toBeInTheDocument();
    expect(screen.getByText(`${start1} – ${end1}`)).toBeInTheDocument();
    expect(screen.getByText('Unpaid')).toBeInTheDocument();

    expect(screen.getByText('Globex Corp')).toBeInTheDocument();
    expect(screen.getByText(start2)).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();

    expect(callMock).toHaveBeenCalledWith(
      'frappe.desk.calendar.get_events',
      expect.objectContaining({
        doctype: 'Sales Invoice',
        field_map: {
          start: 'posting_date',
          end: 'due_date',
          title: 'customer_name',
        },
        filters: [],
      })
    );
    // Preloaded meta was passed, so getMeta should NOT be called
    expect(getMetaMock).not.toHaveBeenCalled();
  });

  it('automatically falls back to getList when frappe.desk.calendar.get_events fails', async () => {
    const eventDay = currentMonthDate(15);

    callMock.mockImplementation((method: string) => {
      if (method === 'frappe.desk.calendar.get_events') {
        return Promise.reject(new Error('Method unsupported'));
      }
      return Promise.resolve([]);
    });

    getListMock.mockImplementation((args) => {
      if (args.doctype === 'Calendar View') {
        return Promise.resolve({ rows: [], keys: [], totalCount: 0, hasMore: false });
      }
      return Promise.resolve({
        rows: [
          {
            name: 'SINV-FALLBACK',
            customer_name: 'Fallback Customer',
            posting_date: eventDay,
            due_date: eventDay,
            status: 'Draft',
          },
        ],
        keys: ['name', 'customer_name', 'posting_date', 'due_date', 'status'],
        totalCount: 1,
        hasMore: false,
      });
    });

    render(
      <MemoryRouter>
        <CalendarView
          doctype="Sales Invoice"
          meta={SALES_INVOICE_META}
          filters={[{ fieldname: 'status', operator: '=', value: 'Draft' }]}
        />
      </MemoryRouter>
    );

    expect(await screen.findByText('Fallback Customer')).toBeInTheDocument();
    expect(screen.getByText('SINV-FALLBACK')).toBeInTheDocument();

    const fallbackCall = getListMock.mock.calls.find(
      ([arg]) => arg.doctype === 'Sales Invoice'
    );
    expect(fallbackCall).toBeDefined();
    expect(fallbackCall?.[0]).toMatchObject({
      doctype: 'Sales Invoice',
      pageLength: 100,
      orderBy: 'posting_date desc',
    });
    const passedFilters = fallbackCall?.[0].filters as FrappeFilter[];
    expect(passedFilters[0]).toEqual(['status', '=', 'Draft']);
    expect(passedFilters[1]?.[0]).toBe('posting_date');
    expect(passedFilters[1]?.[1]).toBe('between');
  });

  it('filters events when clicking a calendar day (including multi-day spans) and restores all on Show All Dates', async () => {
    const user = userEvent.setup();
    const spanStart = currentMonthDate(10);
    const spanEnd = currentMonthDate(12);
    const otherDay = currentMonthDate(20);

    callMock.mockImplementation((method: string) => {
      if (method === 'frappe.desk.calendar.get_events') {
        return Promise.resolve([
          {
            name: 'SINV-SPAN',
            customer_name: 'Multi-day Invoice',
            posting_date: spanStart,
            due_date: spanEnd,
          },
          {
            name: 'SINV-OTHER',
            customer_name: 'Single-day Invoice',
            posting_date: otherDay,
            due_date: otherDay,
          },
        ]);
      }
      return Promise.resolve([]);
    });

    const { container } = render(
      <MemoryRouter>
        <CalendarView doctype="Sales Invoice" meta={SALES_INVOICE_META} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Multi-day Invoice')).toBeInTheDocument();
    expect(screen.getByText('Single-day Invoice')).toBeInTheDocument();

    // Click day 11 — middle of the 10..12 multi-day span (highlighted via hasEvent modifier)
    const day11Button = container.querySelector<HTMLButtonElement>(
      `button[data-day="${currentMonthDayButtonLabel(11)}"]`
    );
    expect(day11Button).not.toBeNull();
    expect(day11Button!.closest('td')?.className).toContain('decoration-primary');
    await user.click(day11Button!);

    expect(screen.getByText('Multi-day Invoice')).toBeInTheDocument();
    expect(screen.queryByText('Single-day Invoice')).not.toBeInTheDocument();

    // Clear date filter via "Show All Dates"
    await user.click(screen.getByRole('button', { name: /show all dates/i }));
    expect(screen.getByText('Multi-day Invoice')).toBeInTheDocument();
    expect(screen.getByText('Single-day Invoice')).toBeInTheDocument();
  });

  it('switches date field via toolbar selector and re-fetches events for the new field', async () => {
    const user = userEvent.setup();
    const dueDate = currentMonthDate(18);

    callMock.mockImplementation((method: string, args?: Record<string, unknown>) => {
      if (method === 'frappe.desk.calendar.get_events') {
        const fieldMap = args?.field_map as { start?: string } | undefined;
        if (fieldMap?.start === 'due_date') {
          return Promise.resolve([
            { name: 'SINV-DUE', customer_name: 'Due Date Event', due_date: dueDate },
          ]);
        }
        return Promise.resolve([
          { name: 'SINV-POST', customer_name: 'Posting Date Event', posting_date: dueDate },
        ]);
      }
      return Promise.resolve([]);
    });

    render(
      <MemoryRouter>
        <CalendarView doctype="Sales Invoice" meta={SALES_INVOICE_META} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Posting Date Event')).toBeInTheDocument();

    // Switch date field to "Due Date"
    await user.click(screen.getByRole('combobox', { name: /calendar view or date field/i }));
    await user.click(await screen.findByRole('option', { name: 'Due Date' }));

    expect(await screen.findByText('Due Date Event')).toBeInTheDocument();
    expect(callMock).toHaveBeenCalledWith(
      'frappe.desk.calendar.get_events',
      expect.objectContaining({
        field_map: expect.objectContaining({ start: 'due_date' }),
      })
    );
  });

  it('invokes onSelectRecord callback when clicking an event card in embedded mode', async () => {
    const user = userEvent.setup();
    const onSelectRecord = vi.fn();
    const day = currentMonthDate(12);

    callMock.mockResolvedValue([
      { name: 'SINV-CLICK', customer_name: 'Clickable Invoice', posting_date: day },
    ]);

    render(
      <MemoryRouter>
        <CalendarView
          doctype="Sales Invoice"
          meta={SALES_INVOICE_META}
          onSelectRecord={onSelectRecord}
          embedded
        />
      </MemoryRouter>
    );

    // Embedded mode hides standalone page h1 heading
    expect(await screen.findByText('Clickable Invoice')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sales Invoice Calendar' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /clickable invoice/i }));
    expect(onSelectRecord).toHaveBeenCalledWith('SINV-CLICK');
  });
});

// ============================================================================
// KanbanView Tests
// ============================================================================

describe('KanbanView', () => {
  it('auto-derives columns from meta Select field options and groups cards by status', async () => {
    callMock.mockImplementation((method: string) => {
      if (method === 'frappe.desk.doctype.kanban_board.kanban_board.get_kanban_boards') {
        return Promise.resolve([]);
      }
      return Promise.resolve({});
    });

    getListMock.mockResolvedValue({
      rows: [
        { name: 'TASK-001', subject: 'Build Calendar', status: 'Open', modified: '2026-08-01', docstatus: 0 },
        { name: 'TASK-002', subject: 'Ship Kanban', status: 'Working', modified: '2026-08-02', docstatus: 0 },
      ],
      keys: ['name', 'modified', 'docstatus', 'status', 'subject'],
      totalCount: 2,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <KanbanView doctype="Task" meta={TASK_META} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Build Calendar')).toBeInTheDocument();
    expect(screen.getByText('Ship Kanban')).toBeInTheDocument();

    const openCol = document.querySelector<HTMLElement>('[data-kanban-column="Open"]');
    const workingCol = document.querySelector<HTMLElement>('[data-kanban-column="Working"]');
    const completedCol = document.querySelector<HTMLElement>('[data-kanban-column="Completed"]');

    expect(openCol).not.toBeNull();
    expect(workingCol).not.toBeNull();
    expect(completedCol).not.toBeNull();

    expect(within(openCol!).getByText('Build Calendar')).toBeInTheDocument();
    expect(within(workingCol!).getByText('Ship Kanban')).toBeInTheDocument();
    expect(within(completedCol!).getByText('No records')).toBeInTheDocument();
  });

  it('renders saved Kanban Board columns (excluding archived) and persists card moves via update_order_for_single_card', async () => {
    const user = userEvent.setup();

    callMock.mockImplementation((method: string) => {
      if (method === 'frappe.desk.doctype.kanban_board.kanban_board.get_kanban_boards') {
        return Promise.resolve([
          { name: 'Engineering Sprint', reference_doctype: 'Task', field_name: 'status' },
        ]);
      }
      if (method === 'frappe.desk.doctype.kanban_board.kanban_board.update_order_for_single_card') {
        return Promise.resolve({});
      }
      return Promise.resolve({});
    });

    const boardDoc: Document = {
      name: 'Engineering Sprint',
      doctype: 'Kanban Board',
      reference_doctype: 'Task',
      field_name: 'status',
      columns: [
        { column_name: 'Open', indicator: 'Blue', status: 'Active' },
        { column_name: 'Completed', indicator: 'Green', status: 'Active' },
        { column_name: 'Archived Col', indicator: 'Gray', status: 'Archived' },
      ],
    };
    getDocMock.mockResolvedValue({ doc: boardDoc, docinfo: {} });

    getListMock.mockResolvedValue({
      rows: [
        { name: 'TASK-101', subject: 'Saved Board Card', status: 'Open', modified: '2026-08-05', docstatus: 0 },
        { name: 'TASK-102', subject: 'Already Done', status: 'Completed', modified: '2026-08-04', docstatus: 0 },
      ],
      keys: ['name', 'modified', 'docstatus', 'status', 'subject'],
      totalCount: 2,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <KanbanView doctype="Task" meta={TASK_META} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Saved Board Card')).toBeInTheDocument();
    // Archived column must be excluded
    expect(document.querySelector('[data-kanban-column="Archived Col"]')).toBeNull();
    expect(document.querySelector('[data-kanban-column="Open"]')).not.toBeNull();
    expect(document.querySelector('[data-kanban-column="Completed"]')).not.toBeNull();

    // Move TASK-101 from Open -> Completed via "Move to…" menu
    await user.click(screen.getByRole('button', { name: 'Move TASK-101 to…' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Completed' }));

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        'frappe.desk.doctype.kanban_board.kanban_board.update_order_for_single_card',
        {
          board_name: 'Engineering Sprint',
          docname: 'TASK-101',
          from_colname: 'Open',
          to_colname: 'Completed',
          from_order: JSON.stringify([]),
          to_order: JSON.stringify(['TASK-102', 'TASK-101']),
        }
      );
    });

    const completedCol = document.querySelector<HTMLElement>('[data-kanban-column="Completed"]');
    expect(within(completedCol!).getByText('Saved Board Card')).toBeInTheDocument();
  });

  it('moves a card via Move to… menu using frappe.client.set_value and updates columns', async () => {
    const user = userEvent.setup();

    callMock.mockImplementation((method: string) => {
      if (method === 'frappe.desk.doctype.kanban_board.kanban_board.get_kanban_boards') {
        return Promise.resolve([]);
      }
      if (method === 'frappe.client.set_value') {
        return Promise.resolve({ name: 'TASK-001', status: 'Working' });
      }
      return Promise.resolve({});
    });

    getListMock.mockResolvedValue({
      rows: [
        { name: 'TASK-001', subject: 'Write Tests', status: 'Open', modified: '2026-08-01', docstatus: 0 },
      ],
      keys: ['name', 'modified', 'docstatus', 'status', 'subject'],
      totalCount: 1,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <KanbanView doctype="Task" meta={TASK_META} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Write Tests')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Move TASK-001 to…' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Working' }));

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'Task',
        name: 'TASK-001',
        fieldname: 'status',
        value: 'Working',
      });
    });

    const workingCol = document.querySelector<HTMLElement>('[data-kanban-column="Working"]');
    const openCol = document.querySelector<HTMLElement>('[data-kanban-column="Open"]');
    expect(within(workingCol!).getByText('Write Tests')).toBeInTheDocument();
    expect(within(openCol!).queryByText('Write Tests')).not.toBeInTheDocument();
  });

  it('rolls back optimistic move and shows destructive toast on server error', async () => {
    const user = userEvent.setup();

    callMock.mockImplementation((method: string) => {
      if (method === 'frappe.desk.doctype.kanban_board.kanban_board.get_kanban_boards') {
        return Promise.resolve([]);
      }
      if (method === 'frappe.client.set_value') {
        return Promise.reject(new Error('Permission denied on status'));
      }
      return Promise.resolve({});
    });

    getListMock.mockResolvedValue({
      rows: [
        { name: 'TASK-ERR', subject: 'Protected Task', status: 'Open', modified: '2026-08-01', docstatus: 0 },
      ],
      keys: ['name', 'modified', 'docstatus', 'status', 'subject'],
      totalCount: 1,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <KanbanView doctype="Task" meta={TASK_META} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Protected Task')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Move TASK-ERR to…' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Completed' }));

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: 'destructive',
          title: 'Failed to move card',
          description: 'Permission denied on status',
        })
      );
    });

    // Card must be rolled back to its original Open column
    const openCol = document.querySelector<HTMLElement>('[data-kanban-column="Open"]');
    const completedCol = document.querySelector<HTMLElement>('[data-kanban-column="Completed"]');
    expect(within(openCol!).getByText('Protected Task')).toBeInTheDocument();
    expect(within(completedCol!).queryByText('Protected Task')).not.toBeInTheDocument();
  });

  it('disables move menu and drag handles in readOnly mode while still allowing onSelectRecord', async () => {
    const user = userEvent.setup();
    const onSelectRecord = vi.fn();

    callMock.mockResolvedValue([]);
    getListMock.mockResolvedValue({
      rows: [
        { name: 'TASK-RO', subject: 'Read Only Task', status: 'Open', modified: '2026-08-01', docstatus: 0 },
      ],
      keys: ['name', 'modified', 'docstatus', 'status', 'subject'],
      totalCount: 1,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <KanbanView
          doctype="Task"
          meta={TASK_META}
          readOnly
          onSelectRecord={onSelectRecord}
          embedded
        />
      </MemoryRouter>
    );

    expect(await screen.findByText('Read Only Task')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /move task-ro to/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /drag task-ro/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Read Only Task' }));
    expect(onSelectRecord).toHaveBeenCalledWith('TASK-RO');
  });

  it('maps numeric docstatus values (0/1/2) cleanly and disables moves when grouping by docstatus', async () => {
    const submittableOnlyMeta: DocTypeMeta = {
      name: 'Journal Entry',
      module: 'Accounts',
      is_submittable: true,
      fields: [{ fieldname: 'voucher_type', fieldtype: 'Data', label: 'Voucher Type' }],
    };

    callMock.mockResolvedValue([]);
    getListMock.mockResolvedValue({
      rows: [
        { name: 'JV-001', docstatus: 0, modified: '2026-08-01' },
        { name: 'JV-002', docstatus: 1, modified: '2026-08-02' },
        { name: 'JV-003', docstatus: 2, modified: '2026-08-03' },
      ],
      keys: ['name', 'modified', 'docstatus'],
      totalCount: 3,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <KanbanView doctype="Journal Entry" meta={submittableOnlyMeta} />
      </MemoryRouter>
    );

    expect(await screen.findByText('JV-001')).toBeInTheDocument();

    const draftCol = document.querySelector<HTMLElement>('[data-kanban-column="Draft"]');
    const submittedCol = document.querySelector<HTMLElement>('[data-kanban-column="Submitted"]');
    const cancelledCol = document.querySelector<HTMLElement>('[data-kanban-column="Cancelled"]');

    expect(within(draftCol!).getByText('JV-001')).toBeInTheDocument();
    expect(within(submittedCol!).getByText('JV-002')).toBeInTheDocument();
    expect(within(cancelledCol!).getByText('JV-003')).toBeInTheDocument();

    // Moves are disabled on docstatus boards
    expect(screen.queryByRole('button', { name: /move jv-001 to/i })).not.toBeInTheDocument();
  });

  it('switches grouping Select field via toolbar selector and re-groups cards', async () => {
    const user = userEvent.setup();

    callMock.mockResolvedValue([]);
    getListMock.mockResolvedValue({
      rows: [
        {
          name: 'TASK-P1',
          subject: 'Urgent Fix',
          status: 'Open',
          priority: 'High',
          modified: '2026-08-01',
          docstatus: 0,
        },
      ],
      keys: ['name', 'modified', 'docstatus', 'status', 'priority', 'subject'],
      totalCount: 1,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <KanbanView doctype="Task" meta={TASK_META} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Urgent Fix')).toBeInTheDocument();
    expect(document.querySelector('[data-kanban-column="Open"]')).not.toBeNull();

    await user.click(screen.getByRole('combobox', { name: /kanban board or group field/i }));
    await user.click(await screen.findByRole('option', { name: 'Priority' }));

    await waitFor(() => {
      expect(document.querySelector('[data-kanban-column="High"]')).not.toBeNull();
    });
    const highCol = document.querySelector<HTMLElement>('[data-kanban-column="High"]');
    expect(within(highCol!).getByText('Urgent Fix')).toBeInTheDocument();
  });
});
