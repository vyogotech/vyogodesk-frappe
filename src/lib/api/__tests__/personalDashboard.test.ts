// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  completeAssignedTask,
  completeTodo,
  createQuickTodo,
  dedupeTodosAgainstTasks,
  eventCoversDate,
  executeWorkflowAction,
  extractPlainText,
  fetchIncomingCommunications,
  fetchMonthEvents,
  fetchMyAssignedTasks,
  fetchMyTodos,
  fetchNotifications,
  fetchPendingApprovals,
  fetchWorkflowTransitions,
  formatEventTimeRange,
  getMonthRange,
  markAllNotificationsRead,
  markCommunicationSeen,
  markNotificationRead,
  type PersonalEventItem,
} from '../personalDashboard';

const { mockGetList, mockCall } = vi.hoisted(() => ({
  mockGetList: vi.fn(),
  mockCall: vi.fn(),
}));

vi.mock('../client', () => ({
  getFrappeClient: () => ({
    getList: mockGetList,
    call: mockCall,
  }),
}));

describe('personalDashboard API helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('extractPlainText strips HTML safely and collapses whitespace', () => {
    expect(extractPlainText('<p>Review <b>PO-001</b><script>alert(1)</script> urgently</p>')).toBe(
      'Review PO-001 urgently'
    );
    expect(extractPlainText(null)).toBe('');
  });

  it('computes local month bounds, date coverage, and event time ranges without UTC drift', () => {
    const feb = new Date(2026, 1, 15);
    expect(getMonthRange(feb)).toEqual({ monthStart: '2026-02-01', monthEnd: '2026-02-28' });

    const timedEvent: PersonalEventItem = {
      name: 'EV-1',
      subject: 'Standup',
      plainDescription: '',
      starts_on: '2026-02-15 09:30:00',
      ends_on: '2026-02-15 10:00:00',
      all_day: 0,
    };
    expect(eventCoversDate(timedEvent, '2026-02-15')).toBe(true);
    expect(eventCoversDate(timedEvent, '2026-02-16')).toBe(false);
    expect(formatEventTimeRange(timedEvent)).toBe('09:30 – 10:00');

    expect(
      formatEventTimeRange({
        ...timedEvent,
        all_day: 1,
      })
    ).toBe('All day');
  });

  it('fetches, creates, and completes ToDos via FrappeClient', async () => {
    mockGetList
      .mockResolvedValueOnce({
        rows: [
          {
            name: 'TD-001',
            description: '<p>Follow up with <strong>ACME</strong></p>',
            status: 'Open',
            priority: 'High',
            date: '2026-12-10',
            reference_type: 'Sales Order',
            reference_name: 'SO-001',
            assigned_by_full_name: 'Jane Doe',
          },
        ],
        keys: [],
        totalCount: 1,
        hasMore: false,
      })
      .mockResolvedValueOnce({
        rows: [
          {
            name: 'TD-002',
            description: 'Personal note without assignee',
            status: 'Open',
            priority: 'Medium',
          },
        ],
        keys: [],
        totalCount: 1,
        hasMore: false,
      });

    const todos = await fetchMyTodos('alice@acme.com');
    expect(mockGetList).toHaveBeenCalledWith(
      expect.objectContaining({
        doctype: 'ToDo',
        filters: [
          ['allocated_to', '=', 'alice@acme.com'],
          ['status', '=', 'Open'],
        ],
      })
    );
    expect(mockGetList).toHaveBeenCalledWith(
      expect.objectContaining({
        doctype: 'ToDo',
        filters: [
          ['owner', '=', 'alice@acme.com'],
          ['allocated_to', 'is', 'not set'],
          ['status', '=', 'Open'],
        ],
      })
    );
    expect(todos.map((t) => t.name)).toEqual(['TD-001', 'TD-002']);
    expect(todos[0]).toMatchObject({
      name: 'TD-001',
      plainDescription: 'Follow up with ACME',
      priority: 'High',
      reference_type: 'Sales Order',
      reference_name: 'SO-001',
    });

    mockCall.mockResolvedValue({});
    await createQuickTodo('Call supplier', { priority: 'High', allocatedTo: 'alice@acme.com' });
    expect(mockCall).toHaveBeenCalledWith('frappe.client.insert', {
      doc: {
        doctype: 'ToDo',
        description: 'Call supplier',
        priority: 'High',
        allocated_to: 'alice@acme.com',
        assigned_by: 'alice@acme.com',
      },
    });

    await completeTodo('TD-001');
    expect(mockCall).toHaveBeenCalledWith('frappe.client.set_value', {
      doctype: 'ToDo',
      name: 'TD-001',
      fieldname: 'status',
      value: 'Closed',
    });
  });

  it('fetches pending workflow approvals, transitions, and applies workflow actions', async () => {
    mockGetList.mockResolvedValueOnce({
      rows: [
        {
          name: 'WFA-001',
          reference_doctype: 'Purchase Order',
          reference_name: 'PO-2026-001',
          workflow_state: 'Pending Approval',
          status: 'Open',
        },
      ],
      keys: [],
      totalCount: 1,
      hasMore: false,
    });

    const approvals = await fetchPendingApprovals();
    expect(approvals).toHaveLength(1);
    expect(approvals[0].reference_name).toBe('PO-2026-001');

    mockCall.mockResolvedValueOnce([
      { action: 'Approve', next_state: 'Approved', allowed: 'Purchase Manager' },
      { action: 'Reject', next_state: 'Rejected', allowed: 'Purchase Manager' },
    ]);
    const transitions = await fetchWorkflowTransitions('Purchase Order', 'PO-2026-001');
    expect(transitions.map((t) => t.action)).toEqual(['Approve', 'Reject']);

    mockCall.mockResolvedValueOnce({});
    await executeWorkflowAction('Purchase Order', 'PO-2026-001', 'Approve');
    expect(mockCall).toHaveBeenCalledWith('frappe.model.workflow.apply_workflow', {
      doc: { doctype: 'Purchase Order', name: 'PO-2026-001' },
      action: 'Approve',
    });
  });

  it('fetches incoming communications, marks seen, fetches notifications, and fetches month events', async () => {
    mockGetList.mockResolvedValueOnce({
      rows: [
        {
          name: 'COMM-001',
          subject: 'Invoice Question',
          sender: 'client@example.com',
          sender_full_name: 'Client Contact',
          communication_medium: 'Email',
          seen: 0,
          has_attachment: 1,
          content: '<div>Hello <b>team</b></div>',
          reference_doctype: 'Sales Invoice',
          reference_name: 'SINV-001',
        },
      ],
      keys: [],
      totalCount: 1,
      hasMore: false,
    });

    const comms = await fetchIncomingCommunications({ unreadOnly: true });
    expect(mockGetList).toHaveBeenCalledWith(
      expect.objectContaining({
        doctype: 'Communication',
        filters: [
          ['communication_type', '=', 'Communication'],
          ['sent_or_received', '=', 'Received'],
          ['email_status', '=', 'Open'],
          ['seen', '=', 0],
        ],
      })
    );
    expect(comms[0].plainSnippet).toBe('Hello team');

    mockCall.mockResolvedValueOnce({});
    await markCommunicationSeen('COMM-001');
    expect(mockCall).toHaveBeenCalledWith('frappe.client.set_value', {
      doctype: 'Communication',
      name: 'COMM-001',
      fieldname: 'seen',
      value: 1,
    });

    mockCall.mockResolvedValueOnce({
      notification_logs: [
        {
          name: 'NL-1',
          type: 'Mention',
          subject: '<b>Jane</b> mentioned you',
          from_user: 'jane@acme.com',
          document_type: 'ToDo',
          document_name: 'TD-001',
          read: 0,
        },
      ],
      user_info: { 'jane@acme.com': { fullname: 'Jane Doe' } },
    });

    const notifs = await fetchNotifications(10);
    expect(notifs[0]).toMatchObject({
      name: 'NL-1',
      plainSubject: 'Jane mentioned you',
      fromUserName: 'Jane Doe',
      read: 0,
    });

    mockCall.mockResolvedValueOnce({});
    await markNotificationRead('NL-1');
    expect(mockCall).toHaveBeenCalledWith(
      'frappe.desk.doctype.notification_log.notification_log.mark_as_read',
      { docname: 'NL-1' }
    );

    mockCall.mockResolvedValueOnce({});
    await markAllNotificationsRead();
    expect(mockCall).toHaveBeenCalledWith(
      'frappe.desk.doctype.notification_log.notification_log.mark_all_as_read'
    );

    mockCall.mockResolvedValueOnce([
      {
        name: 'EV-10',
        subject: 'Weekly Sync',
        starts_on: '2026-12-09 10:00:00',
        ends_on: '2026-12-09 11:00:00',
        all_day: 0,
        event_type: 'Private',
      },
    ]);
    const events = await fetchMonthEvents('2026-12-01', '2026-12-31');
    expect(mockCall).toHaveBeenCalledWith('frappe.desk.doctype.event.event.get_events', {
      start: '2026-12-01',
      end: '2026-12-31',
    });
    expect(events[0].subject).toBe('Weekly Sync');
  });

  it('fetches assigned ERPNext Tasks, completes them, deduplicates linked ToDos, and fails gracefully when Task is unavailable', async () => {
    mockGetList.mockResolvedValueOnce({
      rows: [
        {
          name: 'TASK-001',
          subject: 'RCC Raft Footing Pour',
          project: 'PROJ-0001',
          status: 'Working',
          priority: 'Urgent',
          exp_end_date: '2026-12-20',
          progress: 55.4,
        },
      ],
      keys: [],
      totalCount: 1,
      hasMore: false,
    });

    const tasks = await fetchMyAssignedTasks('alice@acme.com');
    expect(mockGetList).toHaveBeenCalledWith(
      expect.objectContaining({
        doctype: 'Task',
        filters: [
          ['_assign', 'like', '%"alice@acme.com"%'],
          ['status', 'not in', ['Completed', 'Cancelled']],
        ],
      })
    );
    expect(tasks).toEqual([
      expect.objectContaining({
        name: 'TASK-001',
        subject: 'RCC Raft Footing Pour',
        project: 'PROJ-0001',
        status: 'Working',
        priority: 'Urgent',
        progress: 55,
      }),
    ]);

    const deduped = dedupeTodosAgainstTasks(
      [
        {
          name: 'TD-DUP',
          description: 'Assigned TASK-001',
          plainDescription: 'Assigned TASK-001',
          status: 'Open',
          priority: 'Medium',
          reference_type: 'Task',
          reference_name: 'TASK-001',
        },
        {
          name: 'TD-KEEP',
          description: 'Follow up with vendor',
          plainDescription: 'Follow up with vendor',
          status: 'Open',
          priority: 'High',
        },
      ],
      tasks
    );
    expect(deduped.map((t) => t.name)).toEqual(['TD-KEEP']);

    mockCall.mockResolvedValueOnce({});
    await completeAssignedTask('TASK-001');
    expect(mockCall).toHaveBeenCalledWith('frappe.client.set_value', {
      doctype: 'Task',
      name: 'TASK-001',
      fieldname: { status: 'Completed', progress: 100 },
    });

    // Frappe-only bench without ERPNext Task DocType returns [] cleanly
    mockGetList.mockRejectedValueOnce(new Error('DocType Task not found'));
    await expect(fetchMyAssignedTasks('alice@acme.com')).resolves.toEqual([]);
  });
});
