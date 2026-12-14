import { getFrappeClient } from './client';
import type { FrappeFilter } from '../../core/types';
import {
  ApprovalRegistry,
  type ApprovalAction,
  type PendingApprovalItem,
} from '../../core/registry/ApprovalRegistry';

export type { ApprovalAction, PendingApprovalItem };

export type TodoPriority = 'High' | 'Medium' | 'Low';

export interface PersonalTodoItem {
  name: string;
  description: string;
  plainDescription: string;
  status: 'Open' | 'Closed' | 'Cancelled' | string;
  priority: TodoPriority | string;
  date?: string;
  reference_type?: string;
  reference_name?: string;
  assigned_by?: string;
  assigned_by_full_name?: string;
  modified?: string;
}

export interface AssignedTaskItem {
  name: string;
  subject: string;
  project?: string;
  status: string;
  priority: string;
  exp_start_date?: string;
  exp_end_date?: string;
  progress: number;
  is_milestone?: 0 | 1 | boolean;
  modified?: string;
}

export interface WorkflowTransitionOption {
  action: string;
  next_state: string;
  allowed?: string;
}

export interface IncomingCommunicationItem {
  name: string;
  subject: string;
  sender?: string;
  sender_full_name?: string;
  recipients?: string;
  communication_medium?: string;
  communication_date?: string;
  creation?: string;
  seen: 0 | 1 | boolean;
  has_attachment?: 0 | 1 | boolean;
  content?: string;
  text_content?: string;
  plainSnippet: string;
  reference_doctype?: string;
  reference_name?: string;
  status?: string;
}

export interface NotificationLogItem {
  name: string;
  type?: string;
  subject?: string;
  title?: string;
  description?: string;
  plainSubject: string;
  document_type?: string;
  document_name?: string;
  link?: string;
  from_user?: string;
  fromUserName?: string;
  read: 0 | 1 | boolean;
  creation?: string;
}

export interface PersonalEventItem {
  name: string;
  subject: string;
  description?: string;
  plainDescription: string;
  color?: string;
  starts_on: string;
  ends_on?: string;
  all_day?: 0 | 1 | boolean;
  event_type?: string;
  owner?: string;
}

/**
 * Safely extract plain text from Frappe HTML snippets (ToDo descriptions, Notification
 * subjects, Communication bodies) without injecting raw HTML into the React DOM.
 */
export function extractPlainText(htmlOrText?: string | null): string {
  if (!htmlOrText) return '';
  const raw = String(htmlOrText);

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    doc.querySelectorAll('script, style').forEach((node) => node.remove());
    return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  return raw
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Format a local Date as `YYYY-MM-DD` without UTC timezone drift. */
export function toIsoDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Parse a `YYYY-MM-DD` (or Frappe datetime prefix) into a local midnight Date. */
export function parseIsoDateOnly(value?: string | null): Date | null {
  if (!value) return null;
  const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Return `[monthStart, monthEnd]` in `YYYY-MM-DD` for the given visible month. */
export function getMonthRange(month: Date): { monthStart: string; monthEnd: string } {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  return {
    monthStart: toIsoDateString(firstDay),
    monthEnd: toIsoDateString(lastDay),
  };
}

/** Return true if the event spans or occurs on `isoDate` (`YYYY-MM-DD`). */
export function eventCoversDate(event: PersonalEventItem, isoDate: string): boolean {
  const startPart = event.starts_on?.slice(0, 10);
  if (!startPart) return false;
  const endPart = event.ends_on?.slice(0, 10) || startPart;
  const effectiveEnd = endPart >= startPart ? endPart : startPart;
  return isoDate >= startPart && isoDate <= effectiveEnd;
}

/** Format an event's start/end time window for agenda display. */
export function formatEventTimeRange(event: PersonalEventItem): string {
  if (Number(event.all_day) === 1 || event.all_day === true) {
    return 'All day';
  }
  const extractTime = (value?: string): string | null => {
    if (!value) return null;
    const match = value.match(/\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/);
    return match?.[1] ?? null;
  };
  const startTime = extractTime(event.starts_on);
  const endTime = extractTime(event.ends_on);
  if (startTime && endTime && endTime !== startTime) {
    return `${startTime} – ${endTime}`;
  }
  return startTime ?? 'Scheduled';
}

export async function fetchMyTodos(user: string, limit = 25): Promise<PersonalTodoItem[]> {
  const fields = [
    'name',
    'description',
    'status',
    'priority',
    'date',
    'reference_type',
    'reference_name',
    'assigned_by',
    'assigned_by_full_name',
    'modified',
  ];

  // Fetch both tasks explicitly allocated to the user and self-created personal ToDos
  // where `allocated_to` was left blank (matching Frappe's `todo.new_todo` / quick-add).
  const [assignedRes, personalRes] = await Promise.all([
    getFrappeClient().getList<Record<string, unknown>>({
      doctype: 'ToDo',
      fields,
      filters: [
        ['allocated_to', '=', user],
        ['status', '=', 'Open'],
      ],
      orderBy: 'date asc, modified desc',
      pageLength: limit,
    }),
    getFrappeClient().getList<Record<string, unknown>>({
      doctype: 'ToDo',
      fields,
      filters: [
        ['owner', '=', user],
        ['allocated_to', 'is', 'not set'],
        ['status', '=', 'Open'],
      ],
      orderBy: 'date asc, modified desc',
      pageLength: limit,
    }),
  ]);

  const seenNames = new Set<string>();
  const mergedRows: Record<string, unknown>[] = [];
  for (const row of [...assignedRes.rows, ...personalRes.rows]) {
    const name = String(row.name ?? '');
    if (!name || seenNames.has(name)) continue;
    seenNames.add(name);
    mergedRows.push(row);
  }

  return mergedRows.slice(0, limit).map((row) => {
    const description = typeof row.description === 'string' ? row.description : '';
    return {
      name: String(row.name ?? ''),
      description,
      plainDescription: extractPlainText(description) || String(row.name ?? 'Untitled task'),
      status: typeof row.status === 'string' ? row.status : 'Open',
      priority: typeof row.priority === 'string' ? row.priority : 'Medium',
      date: typeof row.date === 'string' && row.date ? row.date : undefined,
      reference_type:
        typeof row.reference_type === 'string' && row.reference_type
          ? row.reference_type
          : undefined,
      reference_name:
        typeof row.reference_name === 'string' && row.reference_name
          ? row.reference_name
          : undefined,
      assigned_by:
        typeof row.assigned_by === 'string' && row.assigned_by ? row.assigned_by : undefined,
      assigned_by_full_name:
        typeof row.assigned_by_full_name === 'string' && row.assigned_by_full_name
          ? row.assigned_by_full_name
          : undefined,
      modified: typeof row.modified === 'string' ? row.modified : undefined,
    };
  });
}

export async function createQuickTodo(
  description: string,
  options?: { priority?: TodoPriority; date?: string; allocatedTo?: string }
): Promise<Record<string, unknown>> {
  return getFrappeClient().call<Record<string, unknown>>('frappe.client.insert', {
    doc: {
      doctype: 'ToDo',
      description: description.trim(),
      priority: options?.priority ?? 'Medium',
      ...(options?.allocatedTo
        ? { allocated_to: options.allocatedTo, assigned_by: options.allocatedTo }
        : {}),
      ...(options?.date ? { date: options.date } : {}),
    },
  });
}

export async function completeTodo(name: string): Promise<void> {
  await getFrappeClient().call('frappe.client.set_value', {
    doctype: 'ToDo',
    name,
    fieldname: 'status',
    value: 'Closed',
  });
}

/**
 * Fetches open ERPNext `Task` records assigned to `user` via Frappe's `_assign` JSON list.
 * Fails gracefully with `[]` on Frappe-only benches where `Task` is not installed or inaccessible.
 */
export async function fetchMyAssignedTasks(user: string, limit = 25): Promise<AssignedTaskItem[]> {
  try {
    const res = await getFrappeClient().getList<Record<string, unknown>>({
      doctype: 'Task',
      fields: [
        'name',
        'subject',
        'project',
        'status',
        'priority',
        'exp_start_date',
        'exp_end_date',
        'progress',
        'is_milestone',
        'modified',
      ],
      filters: [
        ['_assign', 'like', `%"${user}"%`],
        ['status', 'not in', ['Completed', 'Cancelled']],
      ],
      orderBy: 'exp_end_date asc, modified desc',
      pageLength: limit,
    });

    return res.rows.slice(0, limit).map((row) => {
      const rawProgress = Number(row.progress ?? 0);
      const progress = Number.isFinite(rawProgress)
        ? Math.max(0, Math.min(100, Math.round(rawProgress)))
        : 0;
      const name = String(row.name ?? '');
      return {
        name,
        subject:
          typeof row.subject === 'string' && row.subject.trim()
            ? row.subject.trim()
            : name || 'Untitled task',
        project: typeof row.project === 'string' && row.project ? row.project : undefined,
        status: typeof row.status === 'string' && row.status ? row.status : 'Open',
        priority: typeof row.priority === 'string' && row.priority ? row.priority : 'Medium',
        exp_start_date:
          typeof row.exp_start_date === 'string' && row.exp_start_date
            ? row.exp_start_date
            : undefined,
        exp_end_date:
          typeof row.exp_end_date === 'string' && row.exp_end_date ? row.exp_end_date : undefined,
        progress,
        is_milestone:
          row.is_milestone === 1 || row.is_milestone === true ? 1 : 0,
        modified: typeof row.modified === 'string' ? row.modified : undefined,
      };
    });
  } catch {
    return [];
  }
}

export async function completeAssignedTask(name: string): Promise<void> {
  await getFrappeClient().call('frappe.client.set_value', {
    doctype: 'Task',
    name,
    fieldname: { status: 'Completed', progress: 100 },
  });
}

/**
 * Excludes `ToDo` rows pointing to a `Task` already shown in `tasks` so Frappe's Assign To
 * records do not appear twice in My Day.
 */
export function dedupeTodosAgainstTasks(
  todos: readonly PersonalTodoItem[],
  tasks: readonly AssignedTaskItem[]
): PersonalTodoItem[] {
  if (tasks.length === 0) return [...todos];
  const taskNames = new Set(tasks.map((t) => t.name));
  return todos.filter(
    (todo) => !(todo.reference_type === 'Task' && todo.reference_name && taskNames.has(todo.reference_name))
  );
}

export async function fetchPendingApprovals(
  userOrLimit?: string | number,
  limitArg = 25
): Promise<PendingApprovalItem[]> {
  const user = typeof userOrLimit === 'string' ? userOrLimit : '';
  const limit = typeof userOrLimit === 'number' ? userOrLimit : limitArg;
  return ApprovalRegistry.fetchAll(user, limit);
}

export async function fetchWorkflowTransitions(
  doctype: string,
  name: string
): Promise<WorkflowTransitionOption[]> {
  const result = await getFrappeClient().call<Record<string, unknown>[]>(
    'frappe.model.workflow.get_transitions',
    { doc: { doctype, name } }
  );
  if (!Array.isArray(result)) return [];
  return result
    .filter((item) => typeof item?.action === 'string')
    .map((item) => ({
      action: String(item.action),
      next_state: typeof item.next_state === 'string' ? item.next_state : '',
      allowed: typeof item.allowed === 'string' ? item.allowed : undefined,
    }));
}

export async function executeWorkflowAction(
  doctype: string,
  name: string,
  action: string
): Promise<void> {
  await getFrappeClient().call('frappe.model.workflow.apply_workflow', {
    doc: { doctype, name },
    action,
  });
}

export async function fetchIncomingCommunications(options?: {
  unreadOnly?: boolean;
  limit?: number;
}): Promise<IncomingCommunicationItem[]> {
  const filters: FrappeFilter[] = [
    ['communication_type', '=', 'Communication'],
    ['sent_or_received', '=', 'Received'],
    ['email_status', '=', 'Open'],
  ];
  if (options?.unreadOnly) {
    filters.push(['seen', '=', 0]);
  }

  const { rows } = await getFrappeClient().getList<Record<string, unknown>>({
    doctype: 'Communication',
    fields: [
      'name',
      'subject',
      'sender',
      'sender_full_name',
      'recipients',
      'communication_medium',
      'communication_date',
      'creation',
      'seen',
      'has_attachment',
      'content',
      'text_content',
      'reference_doctype',
      'reference_name',
      'status',
    ],
    filters,
    orderBy: 'communication_date desc, creation desc',
    pageLength: options?.limit ?? 25,
  });

  return rows.map((row) => {
    const content = typeof row.content === 'string' ? row.content : undefined;
    const textContent = typeof row.text_content === 'string' ? row.text_content : undefined;
    const rawBody = textContent || content || '';

    return {
      name: String(row.name ?? ''),
      subject:
        typeof row.subject === 'string' && row.subject.trim()
          ? row.subject.trim()
          : '(No subject)',
      sender: typeof row.sender === 'string' ? row.sender : undefined,
      sender_full_name:
        typeof row.sender_full_name === 'string' && row.sender_full_name
          ? row.sender_full_name
          : undefined,
      recipients: typeof row.recipients === 'string' ? row.recipients : undefined,
      communication_medium:
        typeof row.communication_medium === 'string' ? row.communication_medium : undefined,
      communication_date:
        typeof row.communication_date === 'string' ? row.communication_date : undefined,
      creation: typeof row.creation === 'string' ? row.creation : undefined,
      seen: row.seen === 1 || row.seen === true ? 1 : 0,
      has_attachment: row.has_attachment === 1 || row.has_attachment === true ? 1 : 0,
      content,
      text_content: textContent,
      plainSnippet: extractPlainText(rawBody),
      reference_doctype:
        typeof row.reference_doctype === 'string' && row.reference_doctype
          ? row.reference_doctype
          : undefined,
      reference_name:
        typeof row.reference_name === 'string' && row.reference_name
          ? row.reference_name
          : undefined,
      status: typeof row.status === 'string' ? row.status : undefined,
    };
  });
}

export async function markCommunicationSeen(name: string): Promise<void> {
  await getFrappeClient().call('frappe.client.set_value', {
    doctype: 'Communication',
    name,
    fieldname: 'seen',
    value: 1,
  });
}

export async function fetchNotifications(limit = 25): Promise<NotificationLogItem[]> {
  const response = await getFrappeClient().call<{
    notification_logs?: Record<string, unknown>[];
    user_info?: Record<string, { fullname?: string }>;
  }>('frappe.desk.doctype.notification_log.notification_log.get_notification_logs', { limit });

  const logs = Array.isArray(response?.notification_logs) ? response.notification_logs : [];
  const userInfo = response?.user_info ?? {};

  return logs.map((row) => {
    const fromUser = typeof row.from_user === 'string' ? row.from_user : undefined;
    const rawSubject =
      (typeof row.title === 'string' && row.title) ||
      (typeof row.subject === 'string' && row.subject) ||
      'Notification';

    return {
      name: String(row.name ?? ''),
      type: typeof row.type === 'string' ? row.type : undefined,
      subject: typeof row.subject === 'string' ? row.subject : undefined,
      title: typeof row.title === 'string' ? row.title : undefined,
      description: typeof row.description === 'string' ? row.description : undefined,
      plainSubject: extractPlainText(rawSubject) || 'Notification',
      document_type:
        typeof row.document_type === 'string' && row.document_type ? row.document_type : undefined,
      document_name:
        typeof row.document_name === 'string' && row.document_name ? row.document_name : undefined,
      link: typeof row.link === 'string' && row.link ? row.link : undefined,
      from_user: fromUser,
      fromUserName: fromUser ? userInfo[fromUser]?.fullname || fromUser : undefined,
      read: row.read === 1 || row.read === true ? 1 : 0,
      creation: typeof row.creation === 'string' ? row.creation : undefined,
    };
  });
}

export async function markNotificationRead(docname: string): Promise<void> {
  await getFrappeClient().call(
    'frappe.desk.doctype.notification_log.notification_log.mark_as_read',
    { docname }
  );
}

export async function markAllNotificationsRead(): Promise<void> {
  await getFrappeClient().call(
    'frappe.desk.doctype.notification_log.notification_log.mark_all_as_read'
  );
}

export async function fetchMonthEvents(
  monthStart: string,
  monthEnd: string
): Promise<PersonalEventItem[]> {
  const rows = await getFrappeClient().call<Record<string, unknown>[]>(
    'frappe.desk.doctype.event.event.get_events',
    { start: monthStart, end: monthEnd }
  );
  if (!Array.isArray(rows)) return [];

  return rows
    .filter((row) => typeof row?.name === 'string' && typeof row?.starts_on === 'string')
    .map((row) => {
      const description = typeof row.description === 'string' ? row.description : undefined;
      return {
        name: String(row.name),
        subject:
          typeof row.subject === 'string' && row.subject.trim()
            ? row.subject.trim()
            : String(row.name),
        description,
        plainDescription: extractPlainText(description),
        color: typeof row.color === 'string' && row.color ? row.color : undefined,
        starts_on: String(row.starts_on),
        ends_on: typeof row.ends_on === 'string' && row.ends_on ? row.ends_on : undefined,
        all_day: row.all_day === 1 || row.all_day === true ? 1 : 0,
        event_type: typeof row.event_type === 'string' ? row.event_type : undefined,
        owner: typeof row.owner === 'string' ? row.owner : undefined,
      };
    });
}
