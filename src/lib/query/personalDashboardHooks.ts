import { useEffect, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qk } from './keys';
import { getSocket } from '../realtime/socket';
import { ApprovalRegistry } from '../../core/registry/ApprovalRegistry';
import {
  completeAssignedTask,
  completeTodo,
  createQuickTodo,
  executeWorkflowAction,
  fetchIncomingCommunications,
  fetchMonthEvents,
  fetchMyAssignedTasks,
  fetchMyTodos,
  fetchNotifications,
  fetchPendingApprovals,
  fetchWorkflowTransitions,
  getMonthRange,
  markAllNotificationsRead,
  markCommunicationSeen,
  markNotificationRead,
  type ApprovalAction,
  type PendingApprovalItem,
  type TodoPriority,
} from '../api/personalDashboard';

export function useMyTodos(user?: string) {
  return useQuery({
    queryKey: qk.personalTodos(user ?? ''),
    queryFn: () => fetchMyTodos(user!),
    enabled: Boolean(user),
    retry: false,
  });
}

export function useMyAssignedTasks(user?: string) {
  return useQuery({
    queryKey: qk.personalTasks(user ?? ''),
    queryFn: () => fetchMyAssignedTasks(user!),
    enabled: Boolean(user),
    retry: false,
  });
}

export function usePendingApprovals(userOrEnabled?: string | boolean, enabledArg = true) {
  const queryClient = useQueryClient();
  const registryVersion = useSyncExternalStore(
    ApprovalRegistry.subscribe,
    ApprovalRegistry.getSnapshot,
    ApprovalRegistry.getSnapshot
  );

  useEffect(() => {
    if (registryVersion > 0) {
      void queryClient.invalidateQueries({ queryKey: qk.personalApprovals() });
    }
  }, [registryVersion, queryClient]);

  const user = typeof userOrEnabled === 'string' ? userOrEnabled : '';
  const enabled = typeof userOrEnabled === 'boolean' ? userOrEnabled : Boolean(user) && enabledArg;

  return useQuery({
    queryKey: qk.personalApprovals(user || undefined),
    queryFn: () => fetchPendingApprovals(user || undefined),
    enabled,
    retry: false,
  });
}

export function useWorkflowTransitions(
  doctype?: string,
  name?: string,
  enabled = false
) {
  return useQuery({
    queryKey: qk.workflowTransitions(doctype ?? '', name ?? ''),
    queryFn: () => fetchWorkflowTransitions(doctype!, name!),
    enabled: Boolean(enabled && doctype && name),
    retry: false,
  });
}

export function useIncomingCommunications(unreadOnly = false, enabled = true) {
  return useQuery({
    queryKey: qk.personalCommunications(unreadOnly),
    queryFn: () => fetchIncomingCommunications({ unreadOnly }),
    enabled,
    retry: false,
  });
}

export function useNotifications(limit = 25, enabled = true) {
  return useQuery({
    queryKey: qk.personalNotifications(limit),
    queryFn: () => fetchNotifications(limit),
    enabled,
    retry: false,
  });
}

export function useMonthEvents(month: Date, enabled = true) {
  const { monthStart, monthEnd } = getMonthRange(month);
  return useQuery({
    queryKey: qk.personalEvents(monthStart, monthEnd),
    queryFn: () => fetchMonthEvents(monthStart, monthEnd),
    enabled,
    retry: false,
  });
}

export function useCreateQuickTodo(user?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: { description: string; priority?: TodoPriority; date?: string }) =>
      createQuickTodo(args.description, {
        priority: args.priority,
        date: args.date,
        allocatedTo: user,
      }),
    onSuccess: async () => {
      if (user) {
        await queryClient.invalidateQueries({ queryKey: qk.personalTodos(user) });
      }
      await queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'todos'] });
    },
  });
}

export function useCompleteTodo(user?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => completeTodo(name),
    onSuccess: () => {
      if (user) {
        void queryClient.invalidateQueries({ queryKey: qk.personalTodos(user) });
      }
      void queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'todos'] });
    },
  });
}

export function useCompleteAssignedTask(user?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => completeAssignedTask(name),
    onSuccess: (_, name) => {
      if (user) {
        void queryClient.invalidateQueries({ queryKey: qk.personalTasks(user) });
        void queryClient.invalidateQueries({ queryKey: qk.personalTodos(user) });
      }
      void queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'todos'] });
      void queryClient.invalidateQueries({ queryKey: qk.doc('Task', name) });
    },
  });
}

export function useApplyWorkflowAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: { doctype: string; name: string; action: string }) =>
      executeWorkflowAction(args.doctype, args.name, args.action),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: qk.personalApprovals() });
      void queryClient.invalidateQueries({
        queryKey: qk.workflowTransitions(variables.doctype, variables.name),
      });
      void queryClient.invalidateQueries({
        queryKey: qk.doc(variables.doctype, variables.name),
      });
      void queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'notifications'] });
    },
  });
}

export function useExecuteApprovalAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: { item: PendingApprovalItem; action: ApprovalAction }) =>
      args.action.execute(args.item),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: qk.personalApprovals() });
      void queryClient.invalidateQueries({
        queryKey: qk.doc(variables.item.reference_doctype, variables.item.reference_name),
      });
      void queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'notifications'] });
    },
  });
}

export function useMarkCommunicationSeen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => markCommunicationSeen(name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'communications'] });
    },
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => markNotificationRead(name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'notifications'] });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['personalDashboard', 'notifications'] });
    },
  });
}

/**
 * Subscribe to Frappe's realtime `'notification'` event so incoming notifications, mentions,
 * and workflow assignments refresh the Personal Dashboard and Header Bell automatically.
 */
export function useNotificationRealtime(enabled = true): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let cleanup: (() => void) | null = null;

    void getSocket()
      .then((socket) => {
        if (!active) return;
        const handleNotification = () => {
          void queryClient.invalidateQueries({ queryKey: ['personalDashboard'] });
        };
        socket.on('notification', handleNotification);
        cleanup = () => {
          socket.off('notification', handleNotification);
        };
      })
      .catch(() => {
        // Realtime socket is optional in offline/isolated environments
      });

    return () => {
      active = false;
      cleanup?.();
    };
  }, [enabled, queryClient]);
}
