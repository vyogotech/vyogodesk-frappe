// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PersonalDashboard } from '../PersonalDashboard';
import { Header } from '../../Header';
import { CommandProvider } from '../../../contexts/CommandContext';
import { SidebarProvider } from '../../ui/sidebar';
import { toIsoDateString } from '../../../lib/api/personalDashboard';
import { ApprovalRegistry } from '../../../core/registry/ApprovalRegistry';

const { mockGetList, mockCall } = vi.hoisted(() => ({
  mockGetList: vi.fn(),
  mockCall: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getList: mockGetList,
    call: mockCall,
    getMeta: vi.fn().mockRejectedValue(new Error('No meta mocked')),
    getDoc: vi.fn().mockRejectedValue(new Error('No doc mocked')),
  }),
}));

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { name: 'alice@acme.com', email: 'alice@acme.com', full_name: 'Alice Admin' },
    isAuthenticated: true,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('../../../hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('../../../lib/realtime/socket', () => ({
  getSocket: () => Promise.resolve({ on: vi.fn(), off: vi.fn() }),
}));

vi.mock('../../../views/forms/SmartForm', () => ({
  default: ({ doctype, name, onClose }: { doctype: string; name?: string; onClose?: () => void }) => (
    <div data-testid="sheet-smart-form">
      <span>
        SmartForm:{doctype}:{name ?? 'new'}
      </span>
      <button type="button" onClick={onClose}>
        Close Sheet Form
      </button>
    </div>
  ),
}));

function renderDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PersonalDashboard />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PersonalDashboard ("My Day")', () => {
  const todayIso = toIsoDateString(new Date());

  beforeEach(() => {
    vi.clearAllMocks();

    mockGetList.mockImplementation(async ({ doctype }: { doctype: string }) => {
      if (doctype === 'Workflow Action') {
        return {
          rows: [
            {
              name: 'WFA-001',
              reference_doctype: 'Purchase Order',
              reference_name: 'PO-001',
              workflow_state: 'Pending Approval',
              status: 'Open',
              modified: `${todayIso} 08:00:00`,
            },
          ],
          keys: [],
          totalCount: 1,
          hasMore: false,
        };
      }
      if (doctype === 'ToDo') {
        return {
          rows: [
            {
              name: 'TD-001',
              description: '<p>Check stock valuation</p>',
              status: 'Open',
              priority: 'High',
              date: '2020-01-01',
              reference_type: 'Warehouse',
              reference_name: 'Finished Goods',
            },
          ],
          keys: [],
          totalCount: 1,
          hasMore: false,
        };
      }
      if (doctype === 'Communication') {
        return {
          rows: [
            {
              name: 'COMM-001',
              subject: 'Q4 Budget Clarification',
              sender: 'cfo@acme.com',
              sender_full_name: 'CFO',
              communication_medium: 'Email',
              seen: 0,
              has_attachment: 1,
              text_content: 'Please confirm line items.',
              reference_doctype: 'Purchase Order',
              reference_name: 'PO-001',
            },
          ],
          keys: [],
          totalCount: 1,
          hasMore: false,
        };
      }
      return { rows: [], keys: [], totalCount: 0, hasMore: false };
    });

    mockCall.mockImplementation(async (method: string) => {
      if (method === 'frappe.desk.doctype.notification_log.notification_log.get_notification_logs') {
        return {
          notification_logs: [
            {
              name: 'NL-001',
              type: 'Mention',
              title: 'Bob mentioned you on PO-001',
              from_user: 'bob@acme.com',
              document_type: 'Purchase Order',
              document_name: 'PO-001',
              read: 0,
            },
          ],
          user_info: { 'bob@acme.com': { fullname: 'Bob Builder' } },
        };
      }
      if (method === 'frappe.desk.doctype.event.event.get_events') {
        return [
          {
            name: 'EV-001',
            subject: 'Operations Standup',
            starts_on: `${todayIso} 09:00:00`,
            ends_on: `${todayIso} 09:30:00`,
            all_day: 0,
            event_type: 'Private',
          },
        ];
      }
      if (method === 'frappe.model.workflow.get_transitions') {
        return [
          { action: 'Approve', next_state: 'Approved', allowed: 'Purchase Manager' },
          { action: 'Reject', next_state: 'Rejected', allowed: 'Purchase Manager' },
        ];
      }
      return {};
    });
  });

  afterEach(() => {
    ApprovalRegistry.clear();
    cleanup();
  });

  it('renders Approvals, ToDos, Calendar & Events, Communications, and Notifications', async () => {
    renderDashboard();

    expect(await screen.findByText(/Alice/)).toBeInTheDocument();
    expect(await screen.findByText('PO-001')).toBeInTheDocument();
    expect(screen.getByText('Pending Approval')).toBeInTheDocument();
    expect(screen.getByText('Check stock valuation')).toBeInTheDocument();
    expect(screen.getByText('1 overdue')).toBeInTheDocument();
    expect(screen.getByText('Operations Standup')).toBeInTheDocument();
    expect(screen.getByText('09:00 – 09:30')).toBeInTheDocument();
    expect(screen.getByText('Q4 Budget Clarification')).toBeInTheDocument();
    expect(screen.getByText('Bob mentioned you on PO-001')).toBeInTheDocument();
  });

  it('supports completing and quick-adding ToDos, reviewing & approving Workflow Actions, and previewing Communications', async () => {
    const user = userEvent.setup();
    renderDashboard();

    await screen.findByText('Check stock valuation');

    // Quick-add a ToDo
    await user.type(screen.getByPlaceholderText('Add a quick ToDo...'), 'Verify shipment');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.client.insert', {
        doc: {
          doctype: 'ToDo',
          description: 'Verify shipment',
          priority: 'Medium',
          allocated_to: 'alice@acme.com',
          assigned_by: 'alice@acme.com',
        },
      });
    });

    // Complete existing ToDo
    await user.click(screen.getByRole('button', { name: 'Complete ToDo: Check stock valuation' }));
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'ToDo',
        name: 'TD-001',
        fieldname: 'status',
        value: 'Closed',
      });
    });

    // Open Approval in Review Sheet
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByTestId('sheet-smart-form')).toHaveTextContent(
      'SmartForm:Purchase Order:PO-001'
    );
    await user.click(screen.getByRole('button', { name: 'Close Sheet Form' }));

    // Apply inline Approve workflow action
    await user.click(screen.getByRole('button', { name: 'Action' }));
    const approveItem = await screen.findByRole('menuitem', { name: 'Approve' });
    await user.click(approveItem);
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.model.workflow.apply_workflow', {
        doc: { doctype: 'Purchase Order', name: 'PO-001' },
        action: 'Approve',
      });
    });

    // Click Communication to preview and mark seen
    await user.click(screen.getByText('Q4 Budget Clarification'));
    const previewDialog = await screen.findByRole('dialog');
    expect(within(previewDialog).getByText('Please confirm line items.')).toBeInTheDocument();
    expect(within(previewDialog).getByRole('button', { name: 'Open Record' })).toBeInTheDocument();
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'Communication',
        name: 'COMM-001',
        fieldname: 'seen',
        value: 1,
      });
    });
  });

  it('degrades gracefully when one backend section rejects with 403', async () => {
    mockGetList.mockImplementation(async ({ doctype }: { doctype: string }) => {
      if (doctype === 'Workflow Action') {
        throw new Error('Not permitted');
      }
      return { rows: [], keys: [], totalCount: 0, hasMore: false };
    });

    renderDashboard();

    expect(
      await screen.findByText('Workflow approvals unavailable for your current permissions.')
    ).toBeInTheDocument();
    expect(screen.getByText('No matching tasks')).toBeInTheDocument();
  });

  it('Header NotificationBell displays unread count and mark-all-read action', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <CommandProvider>
            <SidebarProvider>
              <Header />
            </SidebarProvider>
          </CommandProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const bellBtn = screen.getByRole('button', { name: 'Notifications' });
    expect(await within(bellBtn).findByText('1')).toBeInTheDocument();

    await user.click(bellBtn);
    expect(await screen.findByText('Bob mentioned you on PO-001')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark all read' }));

    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith(
        'frappe.desk.doctype.notification_log.notification_log.mark_all_as_read'
      );
    });
  });

  it('renders custom declarative approval titles, subtitles, and executes quick actions cleanly', async () => {
    const user = userEvent.setup();
    const executeSpy = vi.fn().mockResolvedValue(undefined);

    ApprovalRegistry.registerSource({
      id: 'test-declarative-leave',
      fetch: async () => [
        {
          name: 'Leave Application::HR-LAP-007',
          reference_doctype: 'Leave Application',
          reference_name: 'HR-LAP-007',
          title: 'Jane Doe',
          subtitle: 'Casual Leave',
          workflow_state: 'Open',
          status: 'Open',
          actions: [
            {
              id: 'approve',
              label: 'Approve',
              execute: executeSpy,
            },
          ],
        },
      ],
    });

    renderDashboard();

    expect(await screen.findByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('Leave Application')).toBeInTheDocument();
    expect(screen.getByText(/Casual Leave/)).toBeInTheDocument();

    const actionButtons = screen.getAllByRole('button', { name: 'Action' });
    await user.click(actionButtons[0]);

    const approveItem = await screen.findByRole('menuitem', { name: 'Approve' });
    await user.click(approveItem);

    await waitFor(() => {
      expect(executeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          reference_doctype: 'Leave Application',
          reference_name: 'HR-LAP-007',
        })
      );
    });
  });

  it('displays assigned ERPNext Tasks alongside deduplicated ToDos, opens Tasks in Sheet, and marks Tasks completed', async () => {
    const user = userEvent.setup();

    mockGetList.mockImplementation(async ({ doctype }: { doctype: string }) => {
      if (doctype === 'Task') {
        return {
          rows: [
            {
              name: 'TASK-042',
              subject: 'Inspect Rebar Cage L2',
              project: 'PROJ-0001',
              status: 'Working',
              priority: 'Urgent',
              exp_end_date: '2020-01-01',
              progress: 65,
            },
          ],
          keys: [],
          totalCount: 1,
          hasMore: false,
        };
      }
      if (doctype === 'ToDo') {
        return {
          rows: [
            {
              name: 'TD-DUP-TASK',
              description: 'Assignment for TASK-042',
              status: 'Open',
              priority: 'Medium',
              reference_type: 'Task',
              reference_name: 'TASK-042',
            },
            {
              name: 'TD-PERSONAL',
              description: 'Call structural consultant',
              status: 'Open',
              priority: 'Medium',
            },
          ],
          keys: [],
          totalCount: 2,
          hasMore: false,
        };
      }
      return { rows: [], keys: [], totalCount: 0, hasMore: false };
    });

    renderDashboard();

    // Assigned Task renders with Project, status, progress, and duplicate Task ToDo is deduplicated
    expect(await screen.findByText('Inspect Rebar Cage L2')).toBeInTheDocument();
    expect(screen.getByText('PROJ-0001')).toBeInTheDocument();
    expect(screen.getByText('65%')).toBeInTheDocument();
    expect(screen.getByText('Call structural consultant')).toBeInTheDocument();
    expect(screen.queryByText('Assignment for TASK-042')).not.toBeInTheDocument();

    // Source tabs switch cleanly between Tasks and ToDos
    const sourceGroup = screen.getByRole('group', { name: 'Work item source' });
    await user.click(within(sourceGroup).getByRole('button', { name: /Tasks/i }));
    expect(screen.getByText('Inspect Rebar Cage L2')).toBeInTheDocument();
    expect(screen.queryByText('Call structural consultant')).not.toBeInTheDocument();

    // Clicking Task opens it in the slide-over SmartForm Sheet
    await user.click(screen.getByRole('button', { name: 'Inspect Rebar Cage L2' }));
    expect(await screen.findByText('SmartForm:Task:TASK-042')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close Sheet Form' }));

    // Completing the Task sends frappe.client.set_value with status Completed & progress 100
    await user.click(screen.getByRole('button', { name: 'Complete Task: Inspect Rebar Cage L2' }));
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.client.set_value', {
        doctype: 'Task',
        name: 'TASK-042',
        fieldname: { status: 'Completed', progress: 100 },
      });
    });
  });
});
