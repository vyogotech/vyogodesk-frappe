import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  Circle,
  ExternalLink,
  FileCheck2,
  Inbox,
  ListTodo,
  Loader2,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../hooks/use-toast';
import { prettyDate } from '../../lib/format/prettyDate';
import {
  dedupeTodosAgainstTasks,
  toIsoDateString,
  type ApprovalAction,
  type AssignedTaskItem,
  type IncomingCommunicationItem,
  type NotificationLogItem,
  type PendingApprovalItem,
  type PersonalTodoItem,
  type TodoPriority,
} from '../../lib/api/personalDashboard';
import {
  useApplyWorkflowAction,
  useCompleteAssignedTask,
  useCompleteTodo,
  useCreateQuickTodo,
  useExecuteApprovalAction,
  useIncomingCommunications,
  useMarkAllNotificationsRead,
  useMarkCommunicationSeen,
  useMarkNotificationRead,
  useMyAssignedTasks,
  useMyTodos,
  useNotificationRealtime,
  useNotifications,
  usePendingApprovals,
  useWorkflowTransitions,
} from '../../lib/query/personalDashboardHooks';
import { StatusBadge } from '../StatusBadge';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import SmartForm from '../../views/forms/SmartForm';
import { PersonalDashboardCalendar } from './PersonalDashboardCalendar';
import { cn } from '../../lib/utils';

type TodoFilter = 'all' | 'high' | 'overdue';
type TaskSourceTab = 'all' | 'tasks' | 'todos';

interface SheetTarget {
  doctype: string;
  name?: string;
  prefill?: Record<string, unknown>;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function isDestructiveAction(action: string): boolean {
  return /reject|cancel|return|decline|deny|close/i.test(action);
}

function priorityTone(priority: string): 'danger' | 'warning' | 'neutral' {
  if (priority === 'High' || priority === 'Urgent') return 'danger';
  if (priority === 'Medium') return 'warning';
  return 'neutral';
}

function taskStatusTone(status: string): 'danger' | 'warning' | 'info' | 'neutral' {
  if (status === 'Overdue') return 'danger';
  if (status === 'Pending Review') return 'warning';
  if (status === 'Working') return 'info';
  return 'neutral';
}

interface ApprovalRowProps {
  item: PendingApprovalItem;
  onReview: (doctype: string, name: string) => void;
  onActionApplied: () => void;
}

const ApprovalRow: React.FC<ApprovalRowProps> = ({ item, onReview, onActionApplied }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    label: string;
    custom?: ApprovalAction;
  } | null>(null);
  const { toast } = useToast();
  const applyAction = useApplyWorkflowAction();
  const executeCustomAction = useExecuteApprovalAction();

  const usesCustomActions = item.actions !== undefined;
  const { data: transitions = [], isLoading: transitionsLoading } = useWorkflowTransitions(
    item.reference_doctype,
    item.reference_name,
    menuOpen && !usesCustomActions
  );

  const isActionPending = applyAction.isPending || executeCustomAction.isPending;

  const runAction = async (action: string) => {
    try {
      await applyAction.mutateAsync({
        doctype: item.reference_doctype,
        name: item.reference_name,
        action,
      });
      toast({
        title: `${action} completed`,
        description: `${item.reference_doctype} ${item.reference_name} updated.`,
      });
      onActionApplied();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to apply workflow action.';
      toast({
        title: 'Action failed',
        description: msg,
        variant: 'destructive',
      });
    }
  };

  const runCustomAction = async (action: ApprovalAction) => {
    try {
      await executeCustomAction.mutateAsync({ item, action });
      toast({
        title: `${action.label} completed`,
        description: `${item.reference_doctype} ${item.reference_name} updated.`,
      });
      onActionApplied();
    } catch (error) {
      const msg = error instanceof Error ? error.message : `Unable to ${action.label.toLowerCase()}.`;
      toast({
        title: 'Action failed',
        description: msg,
        variant: 'destructive',
      });
    }
  };

  const metaLine = [
    item.title ? item.reference_name : null,
    item.subtitle,
    item.modified || item.creation ? `Updated ${prettyDate(item.modified || item.creation)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const menuOptions = usesCustomActions
    ? (item.actions ?? []).map((action) => ({
        key: action.id,
        label: action.label,
        destructive: Boolean(action.destructive ?? isDestructiveAction(action.label)),
        custom: action,
      }))
    : transitions.map((tr) => ({
        key: tr.action,
        label: tr.action,
        destructive: isDestructiveAction(tr.action),
        custom: undefined,
      }));

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border/70 bg-card p-2.5 transition-colors hover:bg-muted/40">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onReview(item.reference_doctype, item.reference_name)}
            className="text-sm font-semibold text-foreground hover:text-primary hover:underline text-left truncate"
          >
            {item.title || item.reference_name}
          </button>
          <Badge variant="outline" className="text-[10px] py-0 font-normal">
            {item.reference_doctype}
          </Badge>
          {item.workflow_state && (
            <StatusBadge tone="warning" className="text-[10px] py-0">
              {item.workflow_state}
            </StatusBadge>
          )}
        </div>
        {metaLine && <p className="text-[11px] text-muted-foreground truncate">{metaLine}</p>}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs"
          onClick={() => onReview(item.reference_doctype, item.reference_name)}
        >
          Review
        </Button>

        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="sm"
              className="h-7 px-2.5 text-xs gap-1"
              disabled={isActionPending}
            >
              {isActionPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <>
                  <span>Action</span>
                  <ChevronDown className="size-3.5" />
                </>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {!usesCustomActions && transitionsLoading ? (
              <div className="flex items-center gap-2 px-2 py-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Loading actions...</span>
              </div>
            ) : menuOptions.length === 0 ? (
              <div className="px-2 py-2 text-xs text-muted-foreground">
                No quick actions available — click Review.
              </div>
            ) : (
              menuOptions.map((option) => (
                <DropdownMenuItem
                  key={option.key}
                  onSelect={() => {
                    if (option.destructive) {
                      setConfirmAction({ label: option.label, custom: option.custom });
                    } else if (option.custom) {
                      void runCustomAction(option.custom);
                    } else {
                      void runAction(option.label);
                    }
                  }}
                  className={
                    option.destructive
                      ? 'text-destructive focus:text-destructive'
                      : undefined
                  }
                >
                  <span>{option.label}</span>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <AlertDialog
          open={Boolean(confirmAction)}
          onOpenChange={(open) => !open && setConfirmAction(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Confirm {confirmAction?.label} on {item.reference_name}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This will apply &ldquo;{confirmAction?.label}&rdquo; to {item.reference_doctype}{' '}
                {item.reference_name}.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  const target = confirmAction;
                  setConfirmAction(null);
                  if (!target) return;
                  if (target.custom) {
                    void runCustomAction(target.custom);
                  } else {
                    void runAction(target.label);
                  }
                }}
              >
                Confirm {confirmAction?.label}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
};

const EMPTY_TODOS: PersonalTodoItem[] = [];
const EMPTY_TASKS: AssignedTaskItem[] = [];
const EMPTY_APPROVALS: PendingApprovalItem[] = [];
const EMPTY_COMMS: IncomingCommunicationItem[] = [];
const EMPTY_NOTIFICATIONS: NotificationLogItem[] = [];

export const PersonalDashboard: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const currentUserId = user?.name || user?.email || '';
  const firstName =
    (user?.full_name || user?.name || 'there').trim().split(/\s+/)[0] || 'there';
  const todayIso = toIsoDateString(new Date());

  const [todoFilter, setTodoFilter] = useState<TodoFilter>('all');
  const [taskSource, setTaskSource] = useState<TaskSourceTab>('all');
  const [newTodoText, setNewTodoText] = useState('');
  const [newTodoPriority, setNewTodoPriority] = useState<TodoPriority>('Medium');
  const [unreadCommsOnly, setUnreadCommsOnly] = useState(false);

  const [sheetTarget, setSheetTarget] = useState<SheetTarget | null>(null);
  const [selectedComm, setSelectedComm] = useState<IncomingCommunicationItem | null>(null);

  useNotificationRealtime(Boolean(currentUserId));

  const todosQuery = useMyTodos(currentUserId);
  const assignedTasksQuery = useMyAssignedTasks(currentUserId);
  const approvalsQuery = usePendingApprovals(currentUserId);
  const commsQuery = useIncomingCommunications(unreadCommsOnly, Boolean(currentUserId));
  const notificationsQuery = useNotifications(25, Boolean(currentUserId));

  const createTodo = useCreateQuickTodo(currentUserId);
  const completeTodo = useCompleteTodo(currentUserId);
  const completeAssignedTask = useCompleteAssignedTask(currentUserId);
  const markCommSeen = useMarkCommunicationSeen();
  const markNotifRead = useMarkNotificationRead();
  const markAllNotifsRead = useMarkAllNotificationsRead();

  const todos = todosQuery.data ?? EMPTY_TODOS;
  const assignedTasks = assignedTasksQuery.data ?? EMPTY_TASKS;
  const approvals = approvalsQuery.data ?? EMPTY_APPROVALS;
  const comms = commsQuery.data ?? EMPTY_COMMS;
  const notifications = notificationsQuery.data ?? EMPTY_NOTIFICATIONS;

  const dedupedTodos = useMemo(
    () => dedupeTodosAgainstTasks(todos, assignedTasks),
    [todos, assignedTasks]
  );

  const overdueTodoCount = useMemo(
    () => dedupedTodos.filter((t) => Boolean(t.date && t.date < todayIso)).length,
    [dedupedTodos, todayIso]
  );

  const overdueTaskCount = useMemo(
    () =>
      assignedTasks.filter(
        (t) => t.status === 'Overdue' || Boolean(t.exp_end_date && t.exp_end_date < todayIso)
      ).length,
    [assignedTasks, todayIso]
  );

  const totalOpenWorkCount = assignedTasks.length + dedupedTodos.length;
  const totalOverdueCount = overdueTaskCount + overdueTodoCount;

  const filteredTasks = useMemo(() => {
    if (todoFilter === 'high') {
      return assignedTasks.filter((t) => t.priority === 'High' || t.priority === 'Urgent');
    }
    if (todoFilter === 'overdue') {
      return assignedTasks.filter(
        (t) => t.status === 'Overdue' || Boolean(t.exp_end_date && t.exp_end_date < todayIso)
      );
    }
    return assignedTasks;
  }, [assignedTasks, todoFilter, todayIso]);

  const filteredTodos = useMemo(() => {
    if (todoFilter === 'high') {
      return dedupedTodos.filter((t) => t.priority === 'High');
    }
    if (todoFilter === 'overdue') {
      return dedupedTodos.filter((t) => Boolean(t.date && t.date < todayIso));
    }
    return dedupedTodos;
  }, [dedupedTodos, todoFilter, todayIso]);

  const visibleTasks = taskSource === 'todos' ? EMPTY_TASKS : filteredTasks;
  const visibleTodos = taskSource === 'tasks' ? EMPTY_TODOS : filteredTodos;

  const unreadCommCount = useMemo(
    () => comms.filter((c) => Number(c.seen) === 0).length,
    [comms]
  );

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => Number(n.read) === 0).length,
    [notifications]
  );

  const handleRefreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['personalDashboard'] });
  };

  const handleCreateTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTodoText.trim();
    if (!trimmed) return;
    try {
      await createTodo.mutateAsync({ description: trimmed, priority: newTodoPriority });
      setNewTodoText('');
      toast({ title: 'ToDo added', description: 'Added to your open tasks.' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to create ToDo.';
      toast({ title: 'Error', description: msg, variant: 'destructive' });
    }
  };

  const handleCompleteTodo = async (todo: PersonalTodoItem) => {
    try {
      await completeTodo.mutateAsync(todo.name);
      toast({ title: 'Task completed', description: todo.plainDescription });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to close ToDo.';
      toast({ title: 'Error', description: msg, variant: 'destructive' });
    }
  };

  const handleCompleteAssignedTask = async (task: AssignedTaskItem) => {
    try {
      await completeAssignedTask.mutateAsync(task.name);
      toast({ title: 'Task completed', description: task.subject });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to complete Task.';
      toast({ title: 'Error', description: msg, variant: 'destructive' });
    }
  };

  const handleOpenCommunication = (comm: IncomingCommunicationItem) => {
    setSelectedComm(comm);
    if (Number(comm.seen) === 0) {
      void markCommSeen.mutateAsync(comm.name).catch(() => {
        // Non-blocking if user only has read permission on Communication
      });
    }
  };

  const handleOpenNotification = (notif: NotificationLogItem) => {
    if (Number(notif.read) === 0) {
      void markNotifRead.mutateAsync(notif.name).catch(() => {});
    }
    if (notif.document_type && notif.document_name) {
      setSheetTarget({ doctype: notif.document_type, name: notif.document_name });
      return;
    }
    if (notif.link && notif.link.startsWith('/')) {
      navigate(notif.link);
    }
  };

  const todayFormatted = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const isAnyRefreshing =
    todosQuery.isFetching ||
    assignedTasksQuery.isFetching ||
    approvalsQuery.isFetching ||
    commsQuery.isFetching ||
    notificationsQuery.isFetching;

  return (
    <div className="w-full bg-background flex flex-col xl:h-[calc(100svh-4.5rem)] xl:overflow-hidden px-5 py-4 gap-3.5">
      {/* Compact Greeting & Refresh Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {getTimeGreeting()}, {firstName}
          </h1>
          <span className="text-xs text-muted-foreground">{todayFormatted}</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 text-xs"
          onClick={handleRefreshAll}
          disabled={isAnyRefreshing}
        >
          <RefreshCw className={cn('size-3.5', isAnyRefreshing && 'animate-spin')} />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Compact Full-Width KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <Card className="border shadow-sm">
          <CardContent className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-muted-foreground">Pending Approvals</p>
              <p className="text-xl font-bold tabular-nums leading-tight text-foreground">
                {approvalsQuery.isLoading ? '—' : approvals.length}
              </p>
            </div>
            <div className="flex size-9 items-center justify-center rounded-lg bg-warning/10 text-warning">
              <FileCheck2 className="size-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border shadow-sm">
          <CardContent className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-muted-foreground">
                {assignedTasks.length > 0 ? 'Tasks & ToDos' : 'Open ToDos'}
              </p>
              <div className="flex items-baseline gap-2">
                <p className="text-xl font-bold tabular-nums leading-tight text-foreground">
                  {todosQuery.isLoading && assignedTasksQuery.isLoading ? '—' : totalOpenWorkCount}
                </p>
                {totalOverdueCount > 0 && (
                  <span className="text-[11px] font-medium text-destructive">
                    {totalOverdueCount} overdue
                  </span>
                )}
              </div>
            </div>
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ListTodo className="size-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border shadow-sm">
          <CardContent className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-muted-foreground">Unread Comms</p>
              <p className="text-xl font-bold tabular-nums leading-tight text-foreground">
                {commsQuery.isLoading ? '—' : unreadCommCount}
              </p>
            </div>
            <div className="flex size-9 items-center justify-center rounded-lg bg-info/10 text-info">
              <Mail className="size-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border shadow-sm">
          <CardContent className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-muted-foreground">Unread Alerts</p>
              <p className="text-xl font-bold tabular-nums leading-tight text-foreground">
                {notificationsQuery.isLoading ? '—' : unreadNotifCount}
              </p>
            </div>
            <div className="flex size-9 items-center justify-center rounded-lg bg-success/10 text-success">
              <Bell className="size-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Full-Width 3-Column Bento Grid: fits cleanly without page scrolling on xl viewports */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-12 gap-3.5 xl:flex-1 xl:min-h-0">
        {/* Column 1: Approvals & ToDos */}
        <div className="xl:col-span-4 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_minmax(0,1.2fr)] gap-3.5 min-w-0 xl:h-full xl:min-h-0">
          {/* Needs My Approval */}
          <Card className="border shadow-sm flex flex-col min-h-0 min-w-0">
            <CardHeader className="px-4 py-3 flex flex-row items-center justify-between gap-2 space-y-0 shrink-0">
              <div className="min-w-0">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <FileCheck2 className="size-4 text-warning shrink-0" />
                  <span>Needs My Approval</span>
                  {approvals.length > 0 && (
                    <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                      {approvals.length}
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription className="text-xs truncate">
                  Open approvals & workflow actions awaiting your decision
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1 shrink-0" asChild>
                <Link to="/doctype/Workflow%20Action">
                  <span>View all</span>
                  <ExternalLink className="size-3" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="px-4 pb-4 pt-0 flex-1 min-h-0 overflow-y-auto">
              {approvalsQuery.isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : approvalsQuery.isError ? (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>Workflow approvals unavailable for your current permissions.</span>
                </div>
              ) : approvals.length === 0 ? (
                <div className="h-full min-h-[100px] flex flex-col items-center justify-center rounded-lg border border-dashed border-border p-4 text-center space-y-1">
                  <CheckCircle2 className="size-5 text-success" />
                  <p className="text-sm font-medium text-foreground">All caught up</p>
                  <p className="text-xs text-muted-foreground">
                    No documents are waiting for your approval.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {approvals.map((item) => (
                    <ApprovalRow
                      key={item.name}
                      item={item}
                      onReview={(doctype, name) => setSheetTarget({ doctype, name })}
                      onActionApplied={handleRefreshAll}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* My Tasks & ToDos */}
          <Card className="border shadow-sm flex flex-col min-h-0 min-w-0">
            <CardHeader className="px-4 py-3 flex flex-row items-center justify-between gap-2 space-y-0 shrink-0">
              <div className="min-w-0">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <ListTodo className="size-4 text-primary shrink-0" />
                  <span>{assignedTasks.length > 0 ? 'My Tasks & ToDos' : 'My ToDos'}</span>
                  {totalOpenWorkCount > 0 && (
                    <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                      {totalOpenWorkCount}
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription className="text-xs truncate">
                  {assignedTasks.length > 0
                    ? 'Assigned ERPNext tasks and personal ToDos'
                    : 'Tasks assigned to you across documents'}
                </CardDescription>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                {(['all', 'high', 'overdue'] as const).map((filterKey) => (
                  <Button
                    key={filterKey}
                    type="button"
                    variant={todoFilter === filterKey ? 'secondary' : 'ghost'}
                    size="sm"
                    className="h-7 px-2 text-xs capitalize"
                    onClick={() => setTodoFilter(filterKey)}
                  >
                    {filterKey}
                  </Button>
                ))}
                <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                  <Link
                    to={taskSource === 'tasks' ? '/doctype/Task' : '/doctype/ToDo'}
                    aria-label={taskSource === 'tasks' ? 'All Tasks' : 'All ToDos'}
                  >
                    <ExternalLink className="size-3" />
                  </Link>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="px-4 pb-4 pt-0 flex flex-col flex-1 min-h-0 gap-3">
              {assignedTasks.length > 0 && (
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <div
                    role="group"
                    aria-label="Work item source"
                    className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5"
                  >
                    {(
                      [
                        { key: 'all', label: 'All', count: totalOpenWorkCount },
                        { key: 'tasks', label: 'Tasks', count: assignedTasks.length },
                        { key: 'todos', label: 'ToDos', count: dedupedTodos.length },
                      ] as const
                    ).map(({ key, label, count }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setTaskSource(key)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                          taskSource === key
                            ? 'bg-background text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        <span>{label}</span>
                        <span className="tabular-nums opacity-75">{count}</span>
                      </button>
                    ))}
                  </div>
                  <Link
                    to="/doctype/Task"
                    className="text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    All Tasks
                  </Link>
                </div>
              )}

              <form onSubmit={handleCreateTodo} className="flex gap-1.5 shrink-0">
                <Input
                  placeholder="Add a quick ToDo..."
                  value={newTodoText}
                  onChange={(e) => setNewTodoText(e.target.value)}
                  className="h-8 flex-1 min-w-0 text-xs"
                />
                <Select
                  value={newTodoPriority}
                  onValueChange={(v) => setNewTodoPriority(v as TodoPriority)}
                >
                  <SelectTrigger className="h-8 w-[84px] shrink-0 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="High">High</SelectItem>
                    <SelectItem value="Medium">Medium</SelectItem>
                    <SelectItem value="Low">Low</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="submit"
                  size="sm"
                  className="h-8 px-2.5 text-xs gap-1 shrink-0"
                  disabled={createTodo.isPending || !newTodoText.trim()}
                >
                  {createTodo.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Plus className="size-3.5" />
                  )}
                  <span>Add</span>
                </Button>
              </form>

              <div className="flex-1 min-h-0 overflow-y-auto">
                {todosQuery.isLoading && assignedTasksQuery.isLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-11 w-full" />
                    <Skeleton className="h-11 w-full" />
                  </div>
                ) : todosQuery.isError && assignedTasks.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>ToDos unavailable for your current permissions.</span>
                  </div>
                ) : visibleTasks.length === 0 && visibleTodos.length === 0 ? (
                  <div className="h-full min-h-[100px] flex flex-col items-center justify-center rounded-lg border border-dashed border-border p-4 text-center space-y-1">
                    <p className="text-sm font-medium text-foreground">No matching tasks</p>
                    <p className="text-xs text-muted-foreground">
                      Add a quick task above or check another filter.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 pr-0.5">
                    {visibleTasks.map((task) => {
                      const isOverdue =
                        task.status === 'Overdue' ||
                        Boolean(task.exp_end_date && task.exp_end_date < todayIso);
                      return (
                        <div
                          key={`task-${task.name}`}
                          className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-card p-2.5 transition-colors hover:bg-muted/40"
                        >
                          <button
                            type="button"
                            onClick={() => void handleCompleteAssignedTask(task)}
                            disabled={completeAssignedTask.isPending}
                            aria-label={`Complete Task: ${task.subject}`}
                            title="Mark Task Completed"
                            className="mt-0.5 text-muted-foreground hover:text-primary transition-colors shrink-0"
                          >
                            <Circle className="size-4" />
                          </button>

                          <div className="min-w-0 flex-1 space-y-1">
                            <button
                              type="button"
                              onClick={() => setSheetTarget({ doctype: 'Task', name: task.name })}
                              className="text-left text-xs font-medium text-foreground leading-snug hover:text-primary transition-colors"
                            >
                              {task.subject}
                            </button>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <StatusBadge
                                tone={taskStatusTone(task.status)}
                                className="text-[10px] py-0"
                              >
                                {task.status}
                              </StatusBadge>
                              <StatusBadge
                                tone={priorityTone(task.priority)}
                                className="text-[10px] py-0"
                              >
                                {task.priority}
                              </StatusBadge>
                              {task.exp_end_date && (
                                <span
                                  className={cn(
                                    'text-muted-foreground',
                                    isOverdue && 'font-medium text-destructive'
                                  )}
                                >
                                  Due {task.exp_end_date}
                                </span>
                              )}
                              {task.project && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSheetTarget({ doctype: 'Project', name: task.project! })
                                  }
                                  className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted/80"
                                >
                                  <span>Project</span>
                                  <span className="text-muted-foreground">·</span>
                                  <span>{task.project}</span>
                                </button>
                              )}
                              {task.progress > 0 && (
                                <span className="inline-flex items-center gap-1.5 text-[10px] tabular-nums text-muted-foreground">
                                  <span className="h-1.5 w-10 overflow-hidden rounded-full bg-muted">
                                    <span
                                      className="block h-full rounded-full bg-primary"
                                      style={{ width: `${task.progress}%` }}
                                    />
                                  </span>
                                  <span>{task.progress}%</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {visibleTodos.map((todo) => {
                      const isOverdue = Boolean(todo.date && todo.date < todayIso);
                      return (
                        <div
                          key={todo.name}
                          className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-card p-2.5 transition-colors hover:bg-muted/40"
                        >
                          <button
                            type="button"
                            onClick={() => void handleCompleteTodo(todo)}
                            disabled={completeTodo.isPending}
                            aria-label={`Complete ToDo: ${todo.plainDescription}`}
                            title="Mark as Done"
                            className="mt-0.5 text-muted-foreground hover:text-primary transition-colors shrink-0"
                          >
                            <Circle className="size-4" />
                          </button>

                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-medium text-foreground leading-snug">
                              {todo.plainDescription}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <StatusBadge
                                tone={priorityTone(todo.priority)}
                                className="text-[10px] py-0"
                              >
                                {todo.priority}
                              </StatusBadge>
                              {todo.date && (
                                <span
                                  className={cn(
                                    'text-muted-foreground',
                                    isOverdue && 'font-medium text-destructive'
                                  )}
                                >
                                  Due {todo.date}
                                </span>
                              )}
                              {todo.reference_type && todo.reference_name && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSheetTarget({
                                      doctype: todo.reference_type!,
                                      name: todo.reference_name!,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted/80"
                                >
                                  <span>{todo.reference_type}</span>
                                  <span className="text-muted-foreground">·</span>
                                  <span>{todo.reference_name}</span>
                                </button>
                              )}
                              {todo.assigned_by_full_name && (
                                <span className="text-muted-foreground">
                                  by {todo.assigned_by_full_name}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Column 2: Emails & Communications + Notifications & Mentions */}
        <div className="xl:col-span-4 grid grid-cols-[minmax(0,1fr)] grid-rows-2 gap-3.5 min-w-0 xl:h-full xl:min-h-0">
          {/* Emails & Communications */}
          <Card className="border shadow-sm flex flex-col min-h-0 min-w-0">
            <CardHeader className="px-4 py-3 flex flex-row items-center justify-between gap-2 space-y-0 shrink-0">
              <div className="min-w-0">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Inbox className="size-4 text-primary shrink-0" />
                  <span>Emails &amp; Communications</span>
                  {unreadCommCount > 0 && (
                    <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                      {unreadCommCount}
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription className="text-xs truncate">
                  Recent incoming messages and replies
                </CardDescription>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  variant={unreadCommsOnly ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => setUnreadCommsOnly((prev) => !prev)}
                >
                  {unreadCommsOnly ? 'Unread' : 'All'}
                </Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                  <Link to="/doctype/Communication" aria-label="All Communications">
                    <ExternalLink className="size-3" />
                  </Link>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="px-4 pb-4 pt-0 flex-1 min-h-0 overflow-y-auto">
              {commsQuery.isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : commsQuery.isError ? (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>Communications unavailable for your current permissions.</span>
                </div>
              ) : comms.length === 0 ? (
                <div className="h-full min-h-[100px] flex items-center justify-center rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  {unreadCommsOnly ? 'No unread communications.' : 'No recent communications.'}
                </div>
              ) : (
                <div className="space-y-1.5 pr-0.5">
                  {comms.map((comm) => {
                    const isUnread = Number(comm.seen) === 0;
                    const when = comm.communication_date || comm.creation;
                    return (
                      <button
                        key={comm.name}
                        type="button"
                        onClick={() => handleOpenCommunication(comm)}
                        className={cn(
                          'w-full text-left flex items-start gap-2 rounded-lg border p-2.5 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          isUnread
                            ? 'border-primary/25 bg-primary/[0.03]'
                            : 'border-border/70 bg-card'
                        )}
                      >
                        <span
                          className={cn(
                            'mt-1.5 size-1.5 shrink-0 rounded-full',
                            isUnread ? 'bg-primary' : 'bg-transparent'
                          )}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[11px] font-medium text-muted-foreground">
                              {comm.sender_full_name || comm.sender || 'Unknown sender'}
                            </span>
                            <div className="flex items-center gap-1 shrink-0 text-[11px] text-muted-foreground">
                              {Boolean(comm.has_attachment) && (
                                <Paperclip className="size-3 shrink-0" />
                              )}
                              {when && <span>{prettyDate(when, true) || when.slice(0, 10)}</span>}
                            </div>
                          </div>
                          <p
                            className={cn(
                              'truncate text-xs text-foreground',
                              isUnread ? 'font-semibold' : 'font-medium'
                            )}
                          >
                            {comm.subject}
                          </p>
                          {comm.plainSnippet && (
                            <p className="line-clamp-1 text-[11px] text-muted-foreground">
                              {comm.plainSnippet}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Notifications & Mentions */}
          <Card className="border shadow-sm flex flex-col min-h-0 min-w-0">
            <CardHeader className="px-4 py-3 flex flex-row items-center justify-between gap-2 space-y-0 shrink-0">
              <div className="min-w-0">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Bell className="size-4 text-primary shrink-0" />
                  <span>Notifications &amp; Mentions</span>
                  {unreadNotifCount > 0 && (
                    <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                      {unreadNotifCount}
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription className="text-xs truncate">
                  Mentions, assignments, and shared documents
                </CardDescription>
              </div>

              {unreadNotifCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs gap-1 shrink-0"
                  disabled={markAllNotifsRead.isPending}
                  onClick={() => void markAllNotifsRead.mutateAsync()}
                >
                  <CheckCheck className="size-3.5" />
                  <span>Mark all read</span>
                </Button>
              )}
            </CardHeader>

            <CardContent className="px-4 pb-4 pt-0 flex-1 min-h-0 overflow-y-auto">
              {notificationsQuery.isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-11 w-full" />
                  <Skeleton className="h-11 w-full" />
                </div>
              ) : notificationsQuery.isError ? (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>Notifications unavailable.</span>
                </div>
              ) : notifications.length === 0 ? (
                <div className="h-full min-h-[100px] flex items-center justify-center rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No notifications yet.
                </div>
              ) : (
                <div className="space-y-1.5 pr-0.5">
                  {notifications.map((notif) => {
                    const isUnread = Number(notif.read) === 0;
                    return (
                      <button
                        key={notif.name}
                        type="button"
                        onClick={() => handleOpenNotification(notif)}
                        className={cn(
                          'w-full text-left flex items-start gap-2 rounded-lg border p-2.5 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          isUnread
                            ? 'border-primary/25 bg-primary/[0.03]'
                            : 'border-border/70 bg-card'
                        )}
                      >
                        <span
                          className={cn(
                            'mt-1.5 size-1.5 shrink-0 rounded-full',
                            isUnread ? 'bg-primary' : 'bg-transparent'
                          )}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p
                            className={cn(
                              'text-xs leading-snug text-foreground',
                              isUnread && 'font-medium'
                            )}
                          >
                            {notif.plainSubject}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            {notif.type && (
                              <Badge variant="outline" className="text-[10px] py-0 font-normal">
                                {notif.type}
                              </Badge>
                            )}
                            {notif.fromUserName && <span>{notif.fromUserName}</span>}
                            {notif.creation && (
                              <span>{prettyDate(notif.creation, true)}</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Column 3: Calendar & Events */}
        <div className="lg:col-span-2 xl:col-span-4 min-w-0 xl:h-full xl:min-h-0">
          <PersonalDashboardCalendar
            onSelectEvent={(eventName) => setSheetTarget({ doctype: 'Event', name: eventName })}
            onCreateEvent={(prefillDate) =>
              setSheetTarget({
                doctype: 'Event',
                prefill: { starts_on: prefillDate },
              })
            }
          />
        </div>
      </div>

      {/* Document / Event Review Sheet */}
      <Sheet
        open={Boolean(sheetTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setSheetTarget(null);
            handleRefreshAll();
          }
        }}
      >
        <SheetContent
          side="right"
          className="w-full sm:max-w-[800px] p-0 overflow-y-auto [&>button]:hidden"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>
              {sheetTarget ? `${sheetTarget.doctype} ${sheetTarget.name ?? 'New'}` : 'Document'}
            </SheetTitle>
            <SheetDescription>Inspect or update the selected Frappe record.</SheetDescription>
          </SheetHeader>
          {sheetTarget && (
            <SmartForm
              doctype={sheetTarget.doctype}
              name={sheetTarget.name}
              prefill={sheetTarget.prefill}
              onSave={() => {
                setSheetTarget(null);
                handleRefreshAll();
              }}
              onClose={() => {
                setSheetTarget(null);
                handleRefreshAll();
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Communication / Email Preview Sheet */}
      <Sheet open={Boolean(selectedComm)} onOpenChange={(open) => !open && setSelectedComm(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
          {selectedComm && (
            <div className="space-y-4">
              <SheetHeader className="space-y-1 text-left">
                <div className="flex items-center gap-2">
                  {selectedComm.communication_medium && (
                    <Badge variant="outline" className="text-xs">
                      {selectedComm.communication_medium}
                    </Badge>
                  )}
                  <Badge variant="secondary" className="text-xs gap-1">
                    <Check className="size-3" />
                    Seen
                  </Badge>
                </div>
                <SheetTitle className="text-lg">{selectedComm.subject}</SheetTitle>
                <SheetDescription className="text-xs space-y-1">
                  <span className="block">
                    From: {selectedComm.sender_full_name || selectedComm.sender || 'Unknown'}
                  </span>
                  {selectedComm.recipients && (
                    <span className="block">To: {selectedComm.recipients}</span>
                  )}
                  {(selectedComm.communication_date || selectedComm.creation) && (
                    <span className="block">
                      Date: {selectedComm.communication_date || selectedComm.creation}
                    </span>
                  )}
                </SheetDescription>
              </SheetHeader>

              {selectedComm.reference_doctype && selectedComm.reference_name && (
                <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-3">
                  <div className="text-xs">
                    <span className="text-muted-foreground">Linked record: </span>
                    <span className="font-medium text-foreground">
                      {selectedComm.reference_doctype} · {selectedComm.reference_name}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      const refDoctype = selectedComm.reference_doctype!;
                      const refName = selectedComm.reference_name!;
                      setSelectedComm(null);
                      setSheetTarget({ doctype: refDoctype, name: refName });
                    }}
                  >
                    Open Record
                  </Button>
                </div>
              )}

              {selectedComm.content ? (
                <iframe
                  title={selectedComm.subject}
                  sandbox=""
                  srcDoc={selectedComm.content}
                  className="w-full min-h-[360px] rounded-lg border border-border bg-background"
                />
              ) : (
                <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm whitespace-pre-wrap text-foreground">
                  {selectedComm.text_content || selectedComm.plainSnippet || 'No message body.'}
                </div>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default PersonalDashboard;
