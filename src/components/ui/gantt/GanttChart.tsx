import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  eachMonthOfInterval,
  eachQuarterOfInterval,
  eachWeekOfInterval,
  endOfMonth,
  endOfQuarter,
  endOfWeek,
  format,
  parseISO,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
} from 'date-fns';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Diamond,
  Download,
  ExternalLink,
  Flame,
  GripVertical,
  IndentDecrease,
  IndentIncrease,
  Layers,
  Loader2,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import { AiRegistry } from '../../../core/registry/AiRegistry';
import { cn } from '../../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { Input } from '../input';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../resizable';
import {
  applyGanttCommands,
  buildGanttAiSnapshot,
  computeBaselineVarianceDays,
  computeCriticalPath,
  computeTaskDurationDays,
  createGanttState,
  getPendingRemovedTaskIds,
  shiftIsoDate,
  toIsoDateString,
} from './schedule';
import { GanttCommandBatchSchema, GanttCommandSchema } from './schema';
import type {
  GanttCommand,
  GanttDataAdapter,
  GanttDependency,
  GanttState,
  GanttTask,
  GanttValidationIssue,
  GanttZoom,
} from './types';

export interface GanttChartProps {
  /** Uncontrolled initial tasks (optional when controlled via `state` or loaded via `adapter.load`). */
  tasks?: readonly GanttTask[];
  /** Uncontrolled initial dependencies (optional when controlled via `state` or loaded via `adapter.load`). */
  dependencies?: readonly GanttDependency[];
  /** Controlled schedule state. Pair with `onStateChange`. */
  state?: GanttState;
  /** Controlled state update callback. */
  onStateChange?: (nextState: GanttState) => void;
  /** Fires whenever tasks or dependencies change due to user interactions or AI commands. */
  onTasksChange?: (tasks: GanttTask[], dependencies: GanttDependency[], state: GanttState) => void;
  /** Pluggable backend adapter for loading, persisting, validating, and opening tasks. */
  adapter?: GanttDataAdapter;
  /** Initial zoom scale when uncontrolled (defaults to `'week'`). */
  defaultZoom?: GanttZoom;
  /** Disables drag/resize/inline edits while keeping zoom, selection, critical path, and baseline inspection active. */
  readOnly?: boolean;
  /** Optional schedule title displayed in the toolbar. */
  title?: string;
  /** Show or hide the built-in toolbar (defaults to `true`). */
  showToolbar?: boolean;
  /** Compact single-pane layout for narrow containers such as `AIChatBar` A2UI cards. */
  compact?: boolean;
  /** Publish live schedule summary into `AIPageContext` via `AiRegistry` (defaults to `true`). */
  publishAiContext?: boolean;
  /** Listen for `gantt.applyCommands` actions via `AiRegistry.onAction` (defaults to `true`). */
  listenAiCommands?: boolean;
  /** Optional callback to open a task record (overrides `adapter.onTaskOpen` when provided). */
  onTaskOpen?: (task: GanttTask) => void;
  /** Maximum scroll viewport height class (defaults to `'h-[580px]'`). */
  heightClassName?: string;
  className?: string;
}

const ROW_HEIGHT_PX = 36;
const HEADER_HEIGHT_PX = 48;

const DAY_WIDTH_BY_ZOOM: Record<GanttZoom, number> = {
  day: 36,
  week: 16,
  month: 5.5,
  quarter: 2.2,
};

const ZOOM_OPTIONS: ReadonlyArray<{ value: GanttZoom; label: string }> = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
];

interface VisibleWbsRow {
  task: GanttTask;
  depth: number;
  hasChildren: boolean;
  wbsCode: string;
}

function computeVisibleWbsRows(
  tasks: readonly GanttTask[],
  collapsedIds: ReadonlySet<string>
): VisibleWbsRow[] {
  const idSet = new Set(tasks.map((t) => t.id));
  const childrenByParent = new Map<string, GanttTask[]>();

  for (const task of tasks) {
    if (task.parentId && idSet.has(task.parentId) && task.parentId !== task.id) {
      const list = childrenByParent.get(task.parentId) ?? [];
      list.push(task);
      childrenByParent.set(task.parentId, list);
    }
  }

  const out: VisibleWbsRow[] = [];
  const visited = new Set<string>();

  const walk = (task: GanttTask, depth: number, prefix: string) => {
    if (visited.has(task.id)) return;
    visited.add(task.id);
    const children = childrenByParent.get(task.id) ?? [];
    const hasChildren = Boolean(task.isGroup || children.length > 0);
    out.push({ task, depth, hasChildren, wbsCode: prefix });
    if (hasChildren && !collapsedIds.has(task.id)) {
      children.forEach((child, idx) => {
        walk(child, depth + 1, `${prefix}.${idx + 1}`);
      });
    }
  };

  let rootCounter = 1;
  for (const task of tasks) {
    if (!task.parentId || !idSet.has(task.parentId) || task.parentId === task.id) {
      walk(task, 0, String(rootCounter));
      rootCounter += 1;
    }
  }

  for (const task of tasks) {
    if (!visited.has(task.id)) {
      walk(task, 0, String(rootCounter));
      rootCounter += 1;
    }
  }

  return out;
}

interface TimelineTick {
  key: string;
  label: string;
  leftPx: number;
  widthPx: number;
}

function buildCalendarHeaderTiers(
  rangeStart: Date,
  rangeEnd: Date,
  zoom: GanttZoom,
  dayPx: number
): { topTicks: TimelineTick[]; bottomTicks: TimelineTick[]; totalWidthPx: number } {
  const totalDays = Math.max(1, differenceInCalendarDays(rangeEnd, rangeStart) + 1);
  const totalWidthPx = Math.max(360, Math.ceil(totalDays * dayPx));

  const offsetPx = (d: Date): number =>
    Math.max(0, differenceInCalendarDays(d, rangeStart) * dayPx);

  const spanPx = (start: Date, end: Date): number => {
    const clampedStart = start < rangeStart ? rangeStart : start;
    const clampedEnd = end > rangeEnd ? rangeEnd : end;
    return Math.max(0, (differenceInCalendarDays(clampedEnd, clampedStart) + 1) * dayPx);
  };

  const topTicks: TimelineTick[] = [];
  const bottomTicks: TimelineTick[] = [];

  if (zoom === 'day') {
    for (const m of eachMonthOfInterval({ start: rangeStart, end: rangeEnd })) {
      const mStart = startOfMonth(m) < rangeStart ? rangeStart : startOfMonth(m);
      const mEnd = endOfMonth(m);
      topTicks.push({
        key: `m-${format(m, 'yyyy-MM')}`,
        label: format(m, 'MMMM yyyy'),
        leftPx: offsetPx(mStart),
        widthPx: spanPx(mStart, mEnd),
      });
    }
    for (const d of eachDayOfInterval({ start: rangeStart, end: rangeEnd })) {
      bottomTicks.push({
        key: `d-${format(d, 'yyyy-MM-dd')}`,
        label: format(d, 'dd'),
        leftPx: offsetPx(d),
        widthPx: dayPx,
      });
    }
  } else if (zoom === 'week') {
    for (const m of eachMonthOfInterval({ start: rangeStart, end: rangeEnd })) {
      const mStart = startOfMonth(m) < rangeStart ? rangeStart : startOfMonth(m);
      const mEnd = endOfMonth(m);
      topTicks.push({
        key: `m-${format(m, 'yyyy-MM')}`,
        label: format(m, 'MMM yyyy'),
        leftPx: offsetPx(mStart),
        widthPx: spanPx(mStart, mEnd),
      });
    }
    for (const w of eachWeekOfInterval({ start: rangeStart, end: rangeEnd }, { weekStartsOn: 1 })) {
      const wStart = w < rangeStart ? rangeStart : w;
      const wEnd = endOfWeek(w, { weekStartsOn: 1 });
      bottomTicks.push({
        key: `w-${format(w, 'yyyy-MM-dd')}`,
        label: format(wStart, 'MMM d'),
        leftPx: offsetPx(wStart),
        widthPx: spanPx(wStart, wEnd),
      });
    }
  } else if (zoom === 'month') {
    const years = new Set<number>();
    for (const m of eachMonthOfInterval({ start: rangeStart, end: rangeEnd })) {
      years.add(m.getFullYear());
      const mStart = startOfMonth(m) < rangeStart ? rangeStart : startOfMonth(m);
      const mEnd = endOfMonth(m);
      bottomTicks.push({
        key: `bm-${format(m, 'yyyy-MM')}`,
        label: format(m, 'MMM'),
        leftPx: offsetPx(mStart),
        widthPx: spanPx(mStart, mEnd),
      });
    }
    for (const yr of years) {
      const yStart = new Date(yr, 0, 1) < rangeStart ? rangeStart : new Date(yr, 0, 1);
      const yEnd = new Date(yr, 11, 31);
      topTicks.push({
        key: `y-${yr}`,
        label: String(yr),
        leftPx: offsetPx(yStart),
        widthPx: spanPx(yStart, yEnd),
      });
    }
  } else {
    const years = new Set<number>();
    for (const q of eachQuarterOfInterval({ start: rangeStart, end: rangeEnd })) {
      years.add(q.getFullYear());
      const qStart = startOfQuarter(q) < rangeStart ? rangeStart : startOfQuarter(q);
      const qEnd = endOfQuarter(q);
      bottomTicks.push({
        key: `q-${format(q, 'yyyy-QQQ')}`,
        label: format(q, 'QQQ'),
        leftPx: offsetPx(qStart),
        widthPx: spanPx(qStart, qEnd),
      });
    }
    for (const yr of years) {
      const yStart = new Date(yr, 0, 1) < rangeStart ? rangeStart : new Date(yr, 0, 1);
      const yEnd = new Date(yr, 11, 31);
      topTicks.push({
        key: `y-${yr}`,
        label: String(yr),
        leftPx: offsetPx(yStart),
        widthPx: spanPx(yStart, yEnd),
      });
    }
  }

  return { topTicks, bottomTicks, totalWidthPx };
}

interface SortableWbsTableRowProps {
  id: string;
  isSelected: boolean;
  aiStatus?: 'added' | 'shifted' | 'removed';
  isGroup: boolean;
  readOnly: boolean;
  onSelect: (e: React.MouseEvent) => void;
  children: (dragHandleProps: {
    attributes: ReturnType<typeof useSortable>['attributes'];
    listeners: ReturnType<typeof useSortable>['listeners'];
  }) => React.ReactNode;
}

const SortableWbsTableRow: React.FC<SortableWbsTableRowProps> = ({
  id,
  isSelected,
  aiStatus,
  isGroup,
  readOnly,
  onSelect,
  children,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: readOnly,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    height: `${ROW_HEIGHT_PX}px`,
  };

  return (
    <tr
      ref={setNodeRef}
      style={style}
      data-task-id={id}
      data-ai-status={aiStatus}
      onClick={onSelect}
      className={cn(
        'border-b border-border text-xs transition-colors',
        isGroup && 'bg-muted/30 font-medium',
        isSelected && 'bg-primary/10',
        aiStatus === 'added' && 'bg-success/10',
        aiStatus === 'shifted' && 'bg-warning/15',
        aiStatus === 'removed' && 'bg-destructive/10 text-muted-foreground line-through',
        isDragging && 'opacity-60'
      )}
    >
      {children({ attributes, listeners })}
    </tr>
  );
};

interface BarDragSession {
  taskId: string;
  mode: 'move' | 'resize-start' | 'resize-end';
  startClientX: number;
  previewDeltaDays: number;
}

export const GanttChart: React.FC<GanttChartProps> = ({
  tasks: tasksProp,
  dependencies: dependenciesProp,
  state: controlledState,
  onStateChange,
  onTasksChange,
  adapter,
  defaultZoom = 'week',
  readOnly = false,
  title,
  showToolbar = true,
  compact = false,
  publishAiContext = true,
  listenAiCommands = true,
  onTaskOpen,
  heightClassName = 'h-[560px]',
  className,
}) => {
  const [internalState, setInternalState] = useState<GanttState>(() =>
    createGanttState({
      tasks: tasksProp ?? [],
      dependencies: dependenciesProp ?? [],
      zoom: defaultZoom,
    })
  );

  const isControlled = controlledState !== undefined;
  const ganttState = isControlled ? controlledState : internalState;
  const stateRef = useRef(ganttState);
  stateRef.current = ganttState;

  const lastEmittedTasksRef = useRef<readonly GanttTask[] | undefined>(tasksProp);

  useEffect(() => {
    if (isControlled) return;
    if (!tasksProp && !dependenciesProp) return;
    if (tasksProp === lastEmittedTasksRef.current && !dependenciesProp) return;

    lastEmittedTasksRef.current = tasksProp;
    setInternalState((prev) => ({
      ...createGanttState({
        tasks: tasksProp ?? prev.tasks,
        dependencies: dependenciesProp ?? prev.dependencies,
        zoom: prev.zoom,
        showBaseline: prev.showBaseline,
        showCriticalPath: prev.showCriticalPath,
        collapsedGroupIds: prev.collapsedGroupIds,
      }),
    }));
  }, [tasksProp, dependenciesProp, isControlled]);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [validationIssues, setValidationIssues] = useState<GanttValidationIssue[]>([]);

  const [editingField, setEditingField] = useState<{
    taskId: string;
    field: 'title' | 'start' | 'end' | 'duration' | 'progress';
  } | null>(null);
  const [draftValue, setDraftValue] = useState<string>('');
  const [dragSession, setDragSession] = useState<BarDragSession | null>(null);

  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const rightScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef<'left' | 'right' | null>(null);

  const commitNextState = useCallback(
    (next: GanttState, notifyTasks = true) => {
      if (!isControlled) {
        setInternalState(next);
      }
      onStateChange?.(next);
      if (
        notifyTasks &&
        onTasksChange &&
        (next.tasks !== stateRef.current.tasks ||
          next.dependencies !== stateRef.current.dependencies)
      ) {
        const pendingRemoved = getPendingRemovedTaskIds(next.aiDiffs);
        const activeTasks = next.tasks.filter((t) => !pendingRemoved.has(t.id));
        lastEmittedTasksRef.current = activeTasks;
        onTasksChange(activeTasks, next.dependencies, next);
      }
    },
    [isControlled, onStateChange, onTasksChange]
  );

  const dispatchCommands = useCallback(
    (commands: GanttCommand | readonly GanttCommand[], source: 'user' | 'ai' = 'user') => {
      const next = applyGanttCommands(stateRef.current, commands, { source });
      if (next !== stateRef.current) {
        commitNextState(next, true);
      }
    },
    [commitNextState]
  );

  // Load via `adapter.load` when provided
  useEffect(() => {
    if (!adapter?.load || isControlled) return;
    let cancelled = false;
    setIsLoading(true);
    setErrorMsg(null);

    void adapter
      .load()
      .then((res) => {
        if (cancelled) return;
        const loaded = createGanttState({
          tasks: res.tasks,
          dependencies: res.dependencies ?? [],
          zoom: stateRef.current.zoom,
          showBaseline: stateRef.current.showBaseline,
          showCriticalPath: stateRef.current.showCriticalPath,
        });
        lastEmittedTasksRef.current = loaded.tasks;
        setInternalState(loaded);
        onStateChange?.(loaded);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load Gantt schedule');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [adapter, isControlled, onStateChange]);

  // Publish compact schedule snapshot into `AIPageContext.gantt`
  useEffect(() => {
    if (!publishAiContext) return;
    const snapshot = buildGanttAiSnapshot(ganttState);
    return AiRegistry.setActivePageContextPatch({ gantt: snapshot });
  }, [ganttState, publishAiContext]);

  // Listen for `gantt.applyCommands` from AI / A2UI surfaces
  useEffect(() => {
    if (!listenAiCommands || readOnly) return;
    return AiRegistry.onAction((action) => {
      if (action.name !== 'gantt.applyCommands') return;
      const rawCommands = action.context?.commands;
      const batchParsed = GanttCommandBatchSchema.safeParse(rawCommands);
      if (batchParsed.success) {
        dispatchCommands(batchParsed.data, 'ai');
        return;
      }
      const singleParsed = GanttCommandSchema.safeParse(rawCommands ?? action.context?.command);
      if (singleParsed.success) {
        dispatchCommands([singleParsed.data], 'ai');
      }
    });
  }, [dispatchCommands, listenAiCommands, readOnly]);

  const dayPx = DAY_WIDTH_BY_ZOOM[ganttState.zoom];

  // Pointer drag / resize listeners for SVG timeline bars
  useEffect(() => {
    if (!dragSession) return;

    const handlePointerMove = (e: PointerEvent) => {
      const dx = e.clientX - dragSession.startClientX;
      const deltaDays = Math.round(dx / dayPx);
      setDragSession((prev) => (prev ? { ...prev, previewDeltaDays: deltaDays } : null));
    };

    const handlePointerUp = () => {
      const current = dragSession;
      setDragSession(null);
      if (!current || current.previewDeltaDays === 0) return;

      if (current.mode === 'move') {
        dispatchCommands([
          {
            type: 'moveTask',
            taskId: current.taskId,
            deltaDays: current.previewDeltaDays,
            cascadeDependencies: true,
          },
        ]);
      } else {
        dispatchCommands([
          {
            type: 'resizeTask',
            taskId: current.taskId,
            edge: current.mode === 'resize-start' ? 'start' : 'end',
            deltaDays: current.previewDeltaDays,
          },
        ]);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [dayPx, dispatchCommands, dragSession]);

  const collapsedSet = useMemo(
    () => new Set(ganttState.collapsedGroupIds),
    [ganttState.collapsedGroupIds]
  );

  const visibleRows = useMemo(
    () => computeVisibleWbsRows(ganttState.tasks, collapsedSet),
    [ganttState.tasks, collapsedSet]
  );

  const pendingRemovedSet = useMemo(
    () => getPendingRemovedTaskIds(ganttState.aiDiffs),
    [ganttState.aiDiffs]
  );

  const criticalPath = useMemo(
    () => computeCriticalPath(ganttState.tasks, ganttState.dependencies, pendingRemovedSet),
    [ganttState.dependencies, ganttState.tasks, pendingRemovedSet]
  );

  const criticalTaskSet = useMemo(
    () => new Set(criticalPath.criticalTaskIds),
    [criticalPath.criticalTaskIds]
  );
  const criticalDepSet = useMemo(
    () => new Set(criticalPath.criticalDependencyIds),
    [criticalPath.criticalDependencyIds]
  );

  const aiDiffStats = useMemo(() => {
    const diffs = Object.values(ganttState.aiDiffs);
    return {
      total: diffs.length,
      added: diffs.filter((d) => d.status === 'added').length,
      shifted: diffs.filter((d) => d.status === 'shifted').length,
      removed: diffs.filter((d) => d.status === 'removed').length,
    };
  }, [ganttState.aiDiffs]);

  // Compute padded timeline date bounds
  const { timelineStart, timelineEnd } = useMemo(() => {
    const today = parseISO(format(new Date(), 'yyyy-MM-dd'));
    if (ganttState.tasks.length === 0) {
      return {
        timelineStart: addDays(startOfWeek(today, { weekStartsOn: 1 }), -3),
        timelineEnd: addDays(today, 35),
      };
    }

    let minIso = ganttState.tasks[0].start;
    let maxIso = ganttState.tasks[0].end;
    for (const t of ganttState.tasks) {
      if (t.start < minIso) minIso = t.start;
      if (t.end > maxIso) maxIso = t.end;
      if (ganttState.showBaseline) {
        if (t.baselineStart && t.baselineStart < minIso) minIso = t.baselineStart;
        if (t.baselineEnd && t.baselineEnd > maxIso) maxIso = t.baselineEnd;
      }
      const prev = ganttState.aiDiffs[t.id]?.previousTask;
      if (prev) {
        if (prev.start < minIso) minIso = prev.start;
        if (prev.end > maxIso) maxIso = prev.end;
      }
    }

    const padBefore = ganttState.zoom === 'day' ? 3 : ganttState.zoom === 'week' ? 7 : 15;
    const padAfter = ganttState.zoom === 'day' ? 10 : ganttState.zoom === 'week' ? 21 : 45;
    return {
      timelineStart: addDays(parseISO(minIso), -padBefore),
      timelineEnd: addDays(parseISO(maxIso), padAfter),
    };
  }, [ganttState.aiDiffs, ganttState.showBaseline, ganttState.tasks, ganttState.zoom]);

  const { topTicks, bottomTicks, totalWidthPx } = useMemo(
    () => buildCalendarHeaderTiers(timelineStart, timelineEnd, ganttState.zoom, dayPx),
    [dayPx, ganttState.zoom, timelineEnd, timelineStart]
  );

  const dateToX = useCallback(
    (isoDate: string): number =>
      differenceInCalendarDays(parseISO(toIsoDateString(isoDate)), timelineStart) * dayPx,
    [dayPx, timelineStart]
  );

  const todayIso = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);
  const todayX = useMemo(() => {
    const x = dateToX(todayIso);
    return x >= 0 && x <= totalWidthPx ? x : null;
  }, [dateToX, todayIso, totalWidthPx]);

  const toggleCollapseGroup = useCallback(
    (taskId: string) => {
      const cur = stateRef.current.collapsedGroupIds;
      const nextCollapsed = cur.includes(taskId)
        ? cur.filter((id) => id !== taskId)
        : [...cur, taskId];
      commitNextState({ ...stateRef.current, collapsedGroupIds: nextCollapsed }, false);
    },
    [commitNextState]
  );

  const handleSelectTask = useCallback(
    (taskId: string, multi: boolean) => {
      const cur = stateRef.current.selectedTaskIds;
      const nextSelected = multi
        ? cur.includes(taskId)
          ? cur.filter((id) => id !== taskId)
          : [...cur, taskId]
        : [taskId];
      commitNextState({ ...stateRef.current, selectedTaskIds: nextSelected }, false);
    },
    [commitNextState]
  );

  const beginInlineEdit = useCallback(
    (
      task: GanttTask,
      field: 'title' | 'start' | 'end' | 'duration' | 'progress',
      hasChildren: boolean
    ) => {
      if (readOnly || pendingRemovedSet.has(task.id)) return;
      if (hasChildren && field !== 'title') return;
      let seed = '';
      if (field === 'title') seed = task.title;
      else if (field === 'start') seed = task.start;
      else if (field === 'end') seed = task.end;
      else if (field === 'duration')
        seed = String(task.durationDays ?? computeTaskDurationDays(task.start, task.end, task.isMilestone));
      else seed = String(task.progress);
      setEditingField({ taskId: task.id, field });
      setDraftValue(seed);
    },
    [pendingRemovedSet, readOnly]
  );

  const commitInlineEdit = useCallback(() => {
    if (!editingField) return;
    const { taskId, field } = editingField;
    const val = draftValue.trim();
    setEditingField(null);

    const target = stateRef.current.tasks.find((t) => t.id === taskId);
    if (!target) return;

    if (field === 'title') {
      if (val && val !== target.title) {
        dispatchCommands([{ type: 'upsertTasks', tasks: [{ ...target, title: val }] }]);
      }
      return;
    }

    if (field === 'progress') {
      const parsed = Number.parseFloat(val);
      if (Number.isFinite(parsed)) {
        dispatchCommands([{ type: 'setProgress', taskId, progress: parsed }]);
      }
      return;
    }

    if (field === 'start') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(val) && val !== target.start) {
        const delta = differenceInCalendarDays(parseISO(val), parseISO(target.start));
        dispatchCommands([{ type: 'moveTask', taskId, deltaDays: delta, cascadeDependencies: true }]);
      }
      return;
    }

    if (field === 'end') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(val) && val !== target.end) {
        dispatchCommands([{ type: 'resizeTask', taskId, end: val }]);
      }
      return;
    }

    if (field === 'duration') {
      const dur = Number.parseInt(val, 10);
      if (Number.isFinite(dur) && dur >= 0) {
        if (dur === 0) {
          dispatchCommands([
            {
              type: 'upsertTasks',
              tasks: [{ ...target, end: target.start, durationDays: 0, isMilestone: true }],
            },
          ]);
        } else {
          const nextEnd = shiftIsoDate(target.start, dur - 1);
          dispatchCommands([{ type: 'resizeTask', taskId, end: nextEnd }]);
        }
      }
    }
  }, [dispatchCommands, draftValue, editingField]);

  const handleAddTask = useCallback(
    (asMilestone = false, position?: { refTaskId: string; mode: 'above' | 'below' }) => {
      if (readOnly) return;
      const refId = position?.refTaskId ?? ganttState.selectedTaskIds[0];
      const refTask = refId ? ganttState.tasks.find((t) => t.id === refId) : undefined;
      const start = refTask ? refTask.start : todayIso;
      const end = asMilestone ? start : shiftIsoDate(start, 4);
      const id = `new-task-${Date.now()}-${ganttState.tasks.length + 1}`;

      const commands: GanttCommand[] = [
        {
          type: 'upsertTasks',
          tasks: [
            {
              id,
              parentId: refTask?.parentId ?? null,
              title: asMilestone ? 'New Milestone' : 'New Task',
              start,
              end,
              progress: 0,
              isMilestone: asMilestone,
            },
          ],
          ...(refId ? { insertAfterTaskId: refId } : {}),
        },
      ];

      if (position?.mode === 'above' && refId) {
        commands.push({
          type: 'reorderTask',
          taskId: id,
          targetTaskId: refId,
          position: 'before',
        });
      }

      dispatchCommands(commands);
      handleSelectTask(id, false);
    },
    [dispatchCommands, ganttState.selectedTaskIds, ganttState.tasks, handleSelectTask, readOnly, todayIso]
  );

  const handleDeleteSelected = useCallback(() => {
    if (readOnly || ganttState.selectedTaskIds.length === 0) return;
    dispatchCommands([{ type: 'deleteTasks', taskIds: ganttState.selectedTaskIds }]);
    commitNextState({ ...stateRef.current, selectedTaskIds: [] }, false);
  }, [commitNextState, dispatchCommands, ganttState.selectedTaskIds, readOnly]);

  const handleExportJson = useCallback(() => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        tasks: ganttState.tasks.filter((t) => !pendingRemovedSet.has(t.id)),
        dependencies: ganttState.dependencies,
        criticalPathTaskIds: criticalPath.criticalTaskIds,
      },
      null,
      2
    );
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(payload).catch(() => undefined);
    }
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${(title || 'gantt-schedule').toLowerCase().replace(/\s+/g, '-')}.json`;
        link.click();
        URL.revokeObjectURL(url);
      } catch {
        // Safe fallback in test environments without Blob URL download
      }
    }
  }, [criticalPath.criticalTaskIds, ganttState.dependencies, ganttState.tasks, pendingRemovedSet, title]);

  const handleSave = useCallback(async () => {
    if (!adapter?.save || isSaving || readOnly) return;
    const activeTasks = ganttState.tasks.filter((t) => !pendingRemovedSet.has(t.id));

    if (adapter.validate) {
      const issues = await adapter.validate(activeTasks, ganttState.dependencies);
      setValidationIssues(issues);
      if (issues.length > 0) return;
    } else {
      setValidationIssues([]);
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      const dirtySet = new Set(ganttState.dirtyTaskIds);
      const dirtyTasks = activeTasks.filter((t) => dirtySet.has(t.id));
      const res = await adapter.save({
        tasks: activeTasks,
        dirtyTasks,
        deletedTaskIds: ganttState.deletedTaskIds,
        dependencies: ganttState.dependencies,
      });

      const cleanState = createGanttState({
        tasks: res && res.tasks ? res.tasks : activeTasks,
        dependencies: res && res.dependencies ? res.dependencies : ganttState.dependencies,
        zoom: ganttState.zoom,
        showBaseline: ganttState.showBaseline,
        showCriticalPath: ganttState.showCriticalPath,
        collapsedGroupIds: ganttState.collapsedGroupIds,
      });
      commitNextState(cleanState, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save schedule');
    } finally {
      setIsSaving(false);
    }
  }, [adapter, commitNextState, ganttState, isSaving, pendingRemovedSet, readOnly]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );

  const handleRowDragEnd = (event: DragEndEvent) => {
    if (readOnly) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeIdx = visibleRows.findIndex((r) => r.task.id === String(active.id));
    const overIdx = visibleRows.findIndex((r) => r.task.id === String(over.id));
    if (activeIdx < 0 || overIdx < 0) return;
    dispatchCommands([
      {
        type: 'reorderTask',
        taskId: String(active.id),
        targetTaskId: String(over.id),
        position: activeIdx < overIdx ? 'after' : 'before',
      },
    ]);
  };

  const openTaskHandler = onTaskOpen ?? adapter?.onTaskOpen;

  const wbsColumns = useMemo<ColumnDef<VisibleWbsRow>[]>(
    () => [
      {
        id: 'task',
        header: 'WBS / Task',
        cell: ({ row }) => {
          const item = row.original;
          const { task, depth, hasChildren, wbsCode } = item;
          const isCollapsed = collapsedSet.has(task.id);
          const isEditingTitle =
            editingField?.taskId === task.id && editingField.field === 'title';
          const variance = ganttState.showBaseline ? computeBaselineVarianceDays(task) : null;
          const isCritical = ganttState.showCriticalPath && criticalTaskSet.has(task.id);

          return (
            <div
              className="flex min-w-0 items-center justify-between gap-1.5"
              style={{ paddingLeft: `${depth * 14}px` }}
            >
              <div className="flex min-w-0 items-center gap-1">
                {hasChildren ? (
                  <button
                    type="button"
                    aria-label={isCollapsed ? `Expand ${task.title}` : `Collapse ${task.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCollapseGroup(task.id);
                    }}
                    className="inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="size-3.5" />
                    ) : (
                      <ChevronDown className="size-3.5" />
                    )}
                  </button>
                ) : task.isMilestone ? (
                  <Diamond className="size-3 shrink-0 text-primary" />
                ) : (
                  <span className="inline-block w-4 shrink-0" />
                )}

                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {wbsCode}
                </span>

                {isEditingTitle ? (
                  <Input
                    autoFocus
                    aria-label="Task title"
                    value={draftValue}
                    onChange={(e) => setDraftValue(e.target.value)}
                    onBlur={commitInlineEdit}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitInlineEdit();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingField(null);
                      }
                    }}
                    className="h-6 min-w-[120px] px-1.5 py-0 text-xs"
                  />
                ) : (
                  <span
                    onDoubleClick={() => beginInlineEdit(task, 'title', hasChildren)}
                    className={cn(
                      'truncate text-foreground',
                      isCritical && 'font-semibold text-destructive'
                    )}
                    title={task.title}
                  >
                    {task.title}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {variance !== null && variance !== 0 && (
                  <span
                    data-testid={`gantt-variance-${task.id}`}
                    className={cn(
                      'rounded px-1 py-0 text-[10px] font-medium tabular-nums',
                      variance > 0
                        ? 'bg-destructive/15 text-destructive'
                        : 'bg-success/15 text-foreground'
                    )}
                  >
                    {variance > 0 ? `+${variance}d` : `${variance}d`}
                  </span>
                )}
                {openTaskHandler && !task.id.startsWith('new-') && (
                  <button
                    type="button"
                    aria-label={`Open ${task.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openTaskHandler(task);
                    }}
                    className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ExternalLink className="size-3" />
                  </button>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'start',
        header: 'Start',
        cell: ({ row }) => {
          const { task, hasChildren } = row.original;
          const isEditing = editingField?.taskId === task.id && editingField.field === 'start';
          return isEditing ? (
            <Input
              autoFocus
              type="date"
              aria-label="Start date"
              value={draftValue}
              onChange={(e) => setDraftValue(e.target.value)}
              onBlur={commitInlineEdit}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitInlineEdit();
                if (e.key === 'Escape') setEditingField(null);
              }}
              className="h-6 w-28 px-1 py-0 text-[11px]"
            />
          ) : (
            <span
              onDoubleClick={() => beginInlineEdit(task, 'start', hasChildren)}
              className="whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground"
            >
              {task.start}
            </span>
          );
        },
      },
      {
        id: 'end',
        header: 'End',
        cell: ({ row }) => {
          const { task, hasChildren } = row.original;
          const isEditing = editingField?.taskId === task.id && editingField.field === 'end';
          return isEditing ? (
            <Input
              autoFocus
              type="date"
              aria-label="End date"
              value={draftValue}
              onChange={(e) => setDraftValue(e.target.value)}
              onBlur={commitInlineEdit}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitInlineEdit();
                if (e.key === 'Escape') setEditingField(null);
              }}
              className="h-6 w-28 px-1 py-0 text-[11px]"
            />
          ) : (
            <span
              onDoubleClick={() => beginInlineEdit(task, 'end', hasChildren)}
              className="whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground"
            >
              {task.end}
            </span>
          );
        },
      },
      {
        id: 'duration',
        header: 'Dur',
        cell: ({ row }) => {
          const { task, hasChildren } = row.original;
          const dur =
            task.durationDays ?? computeTaskDurationDays(task.start, task.end, task.isMilestone);
          const isEditing = editingField?.taskId === task.id && editingField.field === 'duration';
          return isEditing ? (
            <Input
              autoFocus
              aria-label="Duration days"
              value={draftValue}
              onChange={(e) => setDraftValue(e.target.value)}
              onBlur={commitInlineEdit}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitInlineEdit();
                if (e.key === 'Escape') setEditingField(null);
              }}
              className="h-6 w-12 px-1 py-0 text-right text-[11px]"
            />
          ) : (
            <span
              onDoubleClick={() => beginInlineEdit(task, 'duration', hasChildren)}
              className="block text-right tabular-nums text-muted-foreground"
            >
              {task.isMilestone ? '0d' : `${dur}d`}
            </span>
          );
        },
      },
      {
        id: 'progress',
        header: '%',
        cell: ({ row }) => {
          const { task, hasChildren } = row.original;
          const isEditing = editingField?.taskId === task.id && editingField.field === 'progress';
          return isEditing ? (
            <Input
              autoFocus
              aria-label="Completion percent"
              value={draftValue}
              onChange={(e) => setDraftValue(e.target.value)}
              onBlur={commitInlineEdit}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitInlineEdit();
                if (e.key === 'Escape') setEditingField(null);
              }}
              className="h-6 w-12 px-1 py-0 text-right text-[11px]"
            />
          ) : (
            <span
              onDoubleClick={() => beginInlineEdit(task, 'progress', hasChildren)}
              className="block text-right tabular-nums text-foreground"
            >
              {task.progress}%
            </span>
          );
        },
      },
    ],
    [
      beginInlineEdit,
      collapsedSet,
      commitInlineEdit,
      criticalTaskSet,
      draftValue,
      editingField,
      ganttState.showBaseline,
      ganttState.showCriticalPath,
      openTaskHandler,
      toggleCollapseGroup,
    ]
  );

  const table = useReactTable({
    data: visibleRows,
    columns: wbsColumns,
    getCoreRowModel: getCoreRowModel(),
  });

  const handleLeftScroll = () => {
    if (syncingScrollRef.current === 'right') return;
    if (!leftScrollRef.current || !rightScrollRef.current) return;
    syncingScrollRef.current = 'left';
    rightScrollRef.current.scrollTop = leftScrollRef.current.scrollTop;
    requestAnimationFrame(() => {
      syncingScrollRef.current = null;
    });
  };

  const handleRightScroll = () => {
    if (syncingScrollRef.current === 'left') return;
    if (!leftScrollRef.current || !rightScrollRef.current) return;
    syncingScrollRef.current = 'right';
    leftScrollRef.current.scrollTop = rightScrollRef.current.scrollTop;
    requestAnimationFrame(() => {
      syncingScrollRef.current = null;
    });
  };

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingField) return;
    const isMod = e.metaKey || e.ctrlKey;
    if (isMod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      dispatchCommands([{ type: e.shiftKey ? 'redo' : 'undo' }]);
    } else if (isMod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      dispatchCommands([{ type: 'redo' }]);
    }
  };

  // Precompute bar coordinates for visible rows so SVG dependency connectors & bars render cleanly
  const barGeometryById = useMemo(() => {
    const map = new Map<
      string,
      { rowIndex: number; x: number; width: number; centerY: number; isMilestone: boolean }
    >();
    visibleRows.forEach(({ task }, idx) => {
      let effStart = task.start;
      let effEnd = task.end;
      if (dragSession && dragSession.taskId === task.id && dragSession.previewDeltaDays !== 0) {
        if (dragSession.mode === 'move') {
          effStart = shiftIsoDate(task.start, dragSession.previewDeltaDays);
          effEnd = task.isMilestone
            ? effStart
            : shiftIsoDate(task.end, dragSession.previewDeltaDays);
        } else if (dragSession.mode === 'resize-start') {
          const cand = shiftIsoDate(task.start, dragSession.previewDeltaDays);
          effStart = cand > task.end ? task.end : cand;
        } else {
          const cand = shiftIsoDate(task.end, dragSession.previewDeltaDays);
          effEnd = cand < task.start ? task.start : cand;
        }
      }

      const x = dateToX(effStart);
      const durDays = computeTaskDurationDays(effStart, effEnd, task.isMilestone);
      const width = task.isMilestone ? 0 : Math.max(8, durDays * dayPx);
      const centerY = idx * ROW_HEIGHT_PX + ROW_HEIGHT_PX / 2;
      map.set(task.id, {
        rowIndex: idx,
        x,
        width,
        centerY,
        isMilestone: Boolean(task.isMilestone),
      });
    });
    return map;
  }, [dateToX, dayPx, dragSession, visibleRows]);

  const svgHeightPx = Math.max(ROW_HEIGHT_PX * 3, visibleRows.length * ROW_HEIGHT_PX);
  const dirtyCount = ganttState.dirtyTaskIds.length + ganttState.deletedTaskIds.length;
  const primarySelectedId = ganttState.selectedTaskIds[0];

  const renderTimelinePane = () => (
    <div
      ref={rightScrollRef}
      onScroll={handleRightScroll}
      data-testid="gantt-timeline-pane"
      className="h-full w-full overflow-auto print:overflow-visible"
    >
      <div style={{ width: `${totalWidthPx}px` }} className="relative min-h-full">
        {/* Sticky Dual-Tier Calendar Header */}
        <div
          style={{ height: `${HEADER_HEIGHT_PX}px` }}
          className="sticky top-0 z-20 border-b border-border bg-muted/85 backdrop-blur-sm"
        >
          <div className="relative h-6 border-b border-border">
            {topTicks.map((tick) => (
              <div
                key={tick.key}
                style={{ left: `${tick.leftPx}px`, width: `${tick.widthPx}px` }}
                className="absolute top-0 flex h-full items-center truncate border-r border-border px-2 text-[11px] font-semibold text-foreground"
              >
                {tick.label}
              </div>
            ))}
          </div>
          <div className="relative h-6">
            {bottomTicks.map((tick) => (
              <div
                key={tick.key}
                style={{ left: `${tick.leftPx}px`, width: `${tick.widthPx}px` }}
                className="absolute top-0 flex h-full items-center justify-center truncate border-r border-border px-1 text-[10px] tabular-nums text-muted-foreground"
              >
                {tick.label}
              </div>
            ))}
          </div>
        </div>

        {/* SVG Schedule Canvas */}
        <svg
          data-testid="gantt-svg-canvas"
          width={totalWidthPx}
          height={svgHeightPx}
          className="block select-none"
        >
          <defs>
            <marker
              id="gantt-arrow-default"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-muted-foreground" />
            </marker>
            <marker
              id="gantt-arrow-critical"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-destructive" />
            </marker>
          </defs>

          {/* Horizontal row stripes & vertical gridlines */}
          {visibleRows.map(({ task }, idx) => (
            <rect
              key={`row-bg-${task.id}`}
              x={0}
              y={idx * ROW_HEIGHT_PX}
              width={totalWidthPx}
              height={ROW_HEIGHT_PX}
              className={cn(
                'stroke-border/60',
                ganttState.selectedTaskIds.includes(task.id)
                  ? 'fill-primary/5'
                  : idx % 2 === 1
                    ? 'fill-muted/20'
                    : 'fill-transparent'
              )}
              strokeWidth={0.5}
            />
          ))}

          {bottomTicks.map((tick) => (
            <line
              key={`grid-v-${tick.key}`}
              x1={tick.leftPx}
              y1={0}
              x2={tick.leftPx}
              y2={svgHeightPx}
              className="stroke-border/50"
              strokeWidth={1}
            />
          ))}

          {/* Today Marker Line */}
          {todayX !== null && (
            <g data-testid="gantt-today-marker">
              <line
                x1={todayX}
                y1={0}
                x2={todayX}
                y2={svgHeightPx}
                className="stroke-primary"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            </g>
          )}

          {/* Dependency Connector Arrows */}
          {ganttState.dependencies.map((dep) => {
            const fromGeo = barGeometryById.get(dep.fromTaskId);
            const toGeo = barGeometryById.get(dep.toTaskId);
            if (!fromGeo || !toGeo) return null;

            const startX =
              dep.type === 'SS' || dep.type === 'SF'
                ? fromGeo.x
                : fromGeo.x + fromGeo.width;
            const endX =
              dep.type === 'FF' || dep.type === 'SF'
                ? toGeo.x + toGeo.width
                : toGeo.x;
            const startY = fromGeo.centerY;
            const endY = toGeo.centerY;

            const elbowOffset = 10;
            let dPath = '';
            if (endX >= startX + elbowOffset) {
              const midX = startX + Math.min(18, (endX - startX) / 2);
              dPath = `M ${startX} ${startY} L ${midX} ${startY} L ${midX} ${endY} L ${endX} ${endY}`;
            } else {
              const detourY =
                startY < endY
                  ? startY + ROW_HEIGHT_PX / 2
                  : startY - ROW_HEIGHT_PX / 2;
              dPath = `M ${startX} ${startY} L ${startX + elbowOffset} ${startY} L ${startX + elbowOffset} ${detourY} L ${endX - elbowOffset} ${detourY} L ${endX - elbowOffset} ${endY} L ${endX} ${endY}`;
            }

            const isCritDep =
              ganttState.showCriticalPath && criticalDepSet.has(dep.id);

            return (
              <path
                key={dep.id}
                data-testid={`gantt-dep-${dep.id}`}
                d={dPath}
                fill="none"
                strokeWidth={isCritDep ? 1.75 : 1.25}
                markerEnd={
                  isCritDep
                    ? 'url(#gantt-arrow-critical)'
                    : 'url(#gantt-arrow-default)'
                }
                className={cn(
                  isCritDep ? 'stroke-destructive' : 'stroke-muted-foreground/75'
                )}
              />
            );
          })}

          {/* Task Bars, Milestones, Baselines & AI Ghost Previews */}
          {visibleRows.map(({ task, hasChildren }) => {
            const geo = barGeometryById.get(task.id);
            if (!geo) return null;

            const diff = ganttState.aiDiffs[task.id];
            const isRemoved = diff?.status === 'removed';
            const isCritical =
              ganttState.showCriticalPath && criticalTaskSet.has(task.id);
            const barTop = geo.centerY - 10;
            const barHeight = 20;

            return (
              <g
                key={`bar-${task.id}`}
                data-testid={`gantt-bar-${task.id}`}
                data-critical={isCritical ? 'true' : undefined}
                onClick={(e) => handleSelectTask(task.id, e.metaKey || e.ctrlKey || e.shiftKey)}
              >
                {/* Baseline ghost bar */}
                {ganttState.showBaseline && task.baselineStart && task.baselineEnd && (
                  <rect
                    data-testid={`gantt-baseline-${task.id}`}
                    x={dateToX(task.baselineStart)}
                    y={geo.centerY + 9}
                    width={Math.max(
                      6,
                      computeTaskDurationDays(
                        task.baselineStart,
                        task.baselineEnd,
                        task.isMilestone
                      ) * dayPx
                    )}
                    height={4}
                    rx={2}
                    className="fill-muted-foreground/45"
                  />
                )}

                {/* AI previousTask ghost bar when shifted */}
                {diff?.status === 'shifted' && diff.previousTask && (
                  <rect
                    data-testid={`gantt-ai-ghost-${task.id}`}
                    x={dateToX(diff.previousTask.start)}
                    y={barTop}
                    width={Math.max(
                      8,
                      computeTaskDurationDays(
                        diff.previousTask.start,
                        diff.previousTask.end,
                        diff.previousTask.isMilestone
                      ) * dayPx
                    )}
                    height={barHeight}
                    rx={4}
                    strokeDasharray="3 2"
                    className="fill-warning/15 stroke-warning"
                  />
                )}

                {geo.isMilestone ? (
                  <polygon
                    points={`${geo.x},${geo.centerY - 8} ${geo.x + 8},${geo.centerY} ${geo.x},${geo.centerY + 8} ${geo.x - 8},${geo.centerY}`}
                    onPointerDown={(e) => {
                      if (readOnly || isRemoved) return;
                      e.stopPropagation();
                      setDragSession({
                        taskId: task.id,
                        mode: 'move',
                        startClientX: e.clientX,
                        previewDeltaDays: 0,
                      });
                    }}
                    className={cn(
                      'cursor-grab stroke-background',
                      isCritical ? 'fill-destructive' : 'fill-primary',
                      isRemoved && 'opacity-40'
                    )}
                    strokeWidth={1.5}
                  />
                ) : hasChildren ? (
                  /* WBS Group Summary Bar */
                  <g>
                    <rect
                      x={geo.x}
                      y={geo.centerY - 6}
                      width={geo.width}
                      height={8}
                      rx={2}
                      className="fill-foreground/30"
                    />
                    <rect
                      x={geo.x}
                      y={geo.centerY - 6}
                      width={Math.round((geo.width * task.progress) / 100)}
                      height={8}
                      rx={2}
                      className="fill-foreground/75"
                    />
                  </g>
                ) : (
                  /* Leaf Task Bar with Progress & Left/Right Resize Handles */
                  <g className={cn(isRemoved && 'opacity-40')}>
                    <rect
                      x={geo.x}
                      y={barTop}
                      width={geo.width}
                      height={barHeight}
                      rx={4}
                      onPointerDown={(e) => {
                        if (readOnly || isRemoved) return;
                        e.stopPropagation();
                        setDragSession({
                          taskId: task.id,
                          mode: 'move',
                          startClientX: e.clientX,
                          previewDeltaDays: 0,
                        });
                      }}
                      className={cn(
                        !readOnly && 'cursor-grab active:cursor-grabbing',
                        isCritical
                          ? 'fill-destructive/25 stroke-destructive'
                          : diff?.status === 'added'
                            ? 'fill-success/25 stroke-success'
                            : 'fill-primary/25 stroke-primary'
                      )}
                      strokeWidth={1.25}
                    />
                    {task.progress > 0 && (
                      <rect
                        x={geo.x}
                        y={barTop}
                        width={Math.max(2, Math.round((geo.width * task.progress) / 100))}
                        height={barHeight}
                        rx={4}
                        className={cn(
                          'pointer-events-none',
                          isCritical ? 'fill-destructive/80' : 'fill-primary/80'
                        )}
                      />
                    )}

                    {/* Left & Right edge resize handles */}
                    {!readOnly && !isRemoved && geo.width >= 14 && (
                      <>
                        <rect
                          data-testid={`gantt-resize-start-${task.id}`}
                          x={geo.x}
                          y={barTop}
                          width={5}
                          height={barHeight}
                          className="cursor-ew-resize fill-transparent hover:fill-foreground/25"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragSession({
                              taskId: task.id,
                              mode: 'resize-start',
                              startClientX: e.clientX,
                              previewDeltaDays: 0,
                            });
                          }}
                        />
                        <rect
                          data-testid={`gantt-resize-end-${task.id}`}
                          x={geo.x + geo.width - 5}
                          y={barTop}
                          width={5}
                          height={barHeight}
                          className="cursor-ew-resize fill-transparent hover:fill-foreground/25"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragSession({
                              taskId: task.id,
                              mode: 'resize-end',
                              startClientX: e.clientX,
                              previewDeltaDays: 0,
                            });
                          }}
                        />
                      </>
                    )}
                  </g>
                )}

                {/* Inline Bar Label */}
                <text
                  x={(geo.isMilestone ? geo.x + 12 : geo.x + geo.width + 6)}
                  y={geo.centerY + 3.5}
                  className="pointer-events-none fill-foreground text-[11px]"
                >
                  {task.title}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );

  return (
    <div
      data-testid="gantt-chart"
      onKeyDown={handleContainerKeyDown}
      className={cn(
        'flex flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-sm print:border-0 print:shadow-none',
        className
      )}
    >
      {/* Toolbar */}
      {showToolbar && (
        <div
          role="toolbar"
          aria-label={title ? `${title} controls` : 'Gantt schedule controls'}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2 print:hidden"
        >
          <div className="flex flex-wrap items-center gap-2">
            {title && <span className="text-sm font-semibold text-foreground">{title}</span>}
            <Badge variant="secondary" className="text-xs font-normal tabular-nums">
              {ganttState.tasks.filter((t) => !pendingRemovedSet.has(t.id)).length}{' '}
              {ganttState.tasks.length === 1 ? 'task' : 'tasks'}
            </Badge>
            {dirtyCount > 0 && (
              <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                {dirtyCount} unsaved
              </Badge>
            )}

            {!readOnly && (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleAddTask(false)}
                  className="h-7 gap-1 px-2 text-xs"
                >
                  <Plus className="size-3.5" />
                  <span>Add Task</span>
                </Button>
                {!compact && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleAddTask(true)}
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <Diamond className="size-3" />
                      <span className="hidden lg:inline">Milestone</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={!primarySelectedId}
                      onClick={() =>
                        primarySelectedId &&
                        dispatchCommands([{ type: 'indentTask', taskId: primarySelectedId }])
                      }
                      aria-label="Indent selected task"
                      title="Indent task"
                      className="size-7"
                    >
                      <IndentIncrease className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={!primarySelectedId}
                      onClick={() =>
                        primarySelectedId &&
                        dispatchCommands([{ type: 'outdentTask', taskId: primarySelectedId }])
                      }
                      aria-label="Outdent selected task"
                      title="Outdent task"
                      className="size-7"
                    >
                      <IndentDecrease className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={ganttState.selectedTaskIds.length === 0}
                      onClick={handleDeleteSelected}
                      aria-label="Delete selected tasks"
                      title="Delete selected"
                      className="size-7 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={ganttState.history.past.length === 0}
                  onClick={() => dispatchCommands([{ type: 'undo' }])}
                  aria-label="Undo"
                  title="Undo (⌘Z)"
                  className="size-7"
                >
                  <Undo2 className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={ganttState.history.future.length === 0}
                  onClick={() => dispatchCommands([{ type: 'redo' }])}
                  aria-label="Redo"
                  title="Redo (⇧⌘Z)"
                  className="size-7"
                >
                  <Redo2 className="size-3.5" />
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Zoom Segmented Control */}
            <div
              role="group"
              aria-label="Timeline zoom"
              className="inline-flex h-7 items-center rounded-md border border-border bg-muted p-0.5"
            >
              {ZOOM_OPTIONS.map((opt) => {
                const active = ganttState.zoom === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      commitNextState({ ...ganttState, zoom: opt.value }, false)
                    }
                    className={cn(
                      'h-full rounded-sm px-2 text-[11px] font-medium transition-colors',
                      active
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {!compact && (
              <>
                <Button
                  type="button"
                  variant={ganttState.showBaseline ? 'secondary' : 'outline'}
                  size="sm"
                  aria-pressed={ganttState.showBaseline}
                  onClick={() =>
                    commitNextState(
                      { ...ganttState, showBaseline: !ganttState.showBaseline },
                      false
                    )
                  }
                  className="h-7 gap-1 px-2 text-xs"
                >
                  <Layers className="size-3.5" />
                  <span>Baseline</span>
                </Button>
                {!readOnly && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => dispatchCommands([{ type: 'captureBaseline' }])}
                    className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    Capture Baseline
                  </Button>
                )}
                <Button
                  type="button"
                  variant={ganttState.showCriticalPath ? 'secondary' : 'outline'}
                  size="sm"
                  aria-pressed={ganttState.showCriticalPath}
                  onClick={() =>
                    commitNextState(
                      {
                        ...ganttState,
                        showCriticalPath: !ganttState.showCriticalPath,
                      },
                      false
                    )
                  }
                  className="h-7 gap-1 px-2 text-xs"
                >
                  <Flame
                    className={cn(
                      'size-3.5',
                      ganttState.showCriticalPath && 'text-destructive'
                    )}
                  />
                  <span>Critical Path</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Export schedule JSON"
                  title="Export JSON snapshot"
                  onClick={handleExportJson}
                  className="size-7"
                >
                  <Download className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Print schedule"
                  title="Print"
                  onClick={() => {
                    if (typeof window !== 'undefined' && typeof window.print === 'function') {
                      window.print();
                    }
                  }}
                  className="size-7"
                >
                  <Printer className="size-3.5" />
                </Button>
              </>
            )}

            {!readOnly && adapter?.save && (
              <Button
                type="button"
                size="sm"
                disabled={isSaving || (dirtyCount === 0 && aiDiffStats.total === 0)}
                onClick={() => void handleSave()}
                className="h-7 gap-1.5 px-2.5 text-xs"
              >
                {isSaving ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Save className="size-3.5" />
                )}
                <span>Save</span>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Inline AI Schedule Diff Review Banner */}
      {aiDiffStats.total > 0 && (
        <div
          role="region"
          aria-label="AI proposed schedule changes"
          data-testid="gantt-ai-diff-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/60 px-3 py-2 text-xs print:hidden"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="size-3.5 text-primary" />
            <span className="font-medium text-foreground">
              AI proposed {aiDiffStats.total} schedule{' '}
              {aiDiffStats.total === 1 ? 'update' : 'updates'}
            </span>
            {aiDiffStats.added > 0 && (
              <span className="rounded bg-success/10 px-1.5 py-0.5 font-medium text-foreground">
                +{aiDiffStats.added} added
              </span>
            )}
            {aiDiffStats.shifted > 0 && (
              <span className="rounded bg-warning/15 px-1.5 py-0.5 font-medium text-foreground">
                ~{aiDiffStats.shifted} shifted
              </span>
            )}
            {aiDiffStats.removed > 0 && (
              <span className="rounded bg-destructive/10 px-1.5 py-0.5 font-medium text-destructive">
                -{aiDiffStats.removed} removed
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Revert AI schedule changes"
              onClick={() => dispatchCommands([{ type: 'revertAiChanges' }])}
              className="h-7 gap-1 px-2 text-xs"
            >
              <RotateCcw className="size-3" />
              <span>Revert (⌘Z)</span>
            </Button>
            <Button
              type="button"
              size="sm"
              aria-label="Accept AI schedule changes"
              onClick={() => dispatchCommands([{ type: 'acceptAiChanges' }])}
              className="h-7 gap-1 px-2.5 text-xs"
            >
              <Check className="size-3.5" />
              <span>Accept</span>
            </Button>
          </div>
        </div>
      )}

      {/* Error / Validation Alert */}
      {(errorMsg || validationIssues.length > 0) && (
        <div
          role="alert"
          className="border-b border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {errorMsg ?? validationIssues.map((v) => v.message).join(' · ')}
        </div>
      )}

      {/* Main Split-Pane Body */}
      <div className={cn('w-full print:h-auto', heightClassName)}>
        {isLoading ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span>Loading schedule...</span>
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
            <span>No scheduled tasks found.</span>
            {!readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleAddTask(false)}
                className="h-7 gap-1 text-xs"
              >
                <Plus className="size-3.5" />
                <span>Create First Task</span>
              </Button>
            )}
          </div>
        ) : compact ? (
          renderTimelinePane()
        ) : (
          <ResizablePanelGroup direction="horizontal" className="h-full w-full">
            <ResizablePanel defaultSize={42} minSize={24}>
              <div
                ref={leftScrollRef}
                onScroll={handleLeftScroll}
                data-testid="gantt-wbs-pane"
                className="h-full w-full overflow-auto border-r border-border print:overflow-visible"
              >
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleRowDragEnd}
                >
                  <table className="w-full border-collapse text-xs">
                    <thead
                      style={{ height: `${HEADER_HEIGHT_PX}px` }}
                      className="sticky top-0 z-20 border-b border-border bg-muted/85 backdrop-blur-sm"
                    >
                      {table.getHeaderGroups().map((hg) => (
                        <tr key={hg.id}>
                          {!readOnly && (
                            <th
                              aria-label="Reorder"
                              className="w-7 px-1 text-center font-medium text-muted-foreground"
                            />
                          )}
                          {hg.headers.map((header) => (
                            <th
                              key={header.id}
                              className={cn(
                                'px-2 text-left text-[11px] font-semibold text-muted-foreground',
                                (header.id === 'duration' || header.id === 'progress') &&
                                  'text-right'
                              )}
                            >
                              {header.isPlaceholder
                                ? null
                                : flexRender(
                                    header.column.columnDef.header,
                                    header.getContext()
                                  )}
                            </th>
                          ))}
                        </tr>
                      ))}
                    </thead>

                    <SortableContext
                      items={visibleRows.map((r) => r.task.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <tbody>
                        {table.getRowModel().rows.map((row) => {
                          const { task, hasChildren } = row.original;
                          const diff = ganttState.aiDiffs[task.id];
                          const isSelected = ganttState.selectedTaskIds.includes(task.id);

                          return (
                            <SortableWbsTableRow
                              key={task.id}
                              id={task.id}
                              isSelected={isSelected}
                              aiStatus={diff?.status}
                              isGroup={hasChildren}
                              readOnly={readOnly}
                              onSelect={(e) =>
                                handleSelectTask(
                                  task.id,
                                  e.metaKey || e.ctrlKey || e.shiftKey
                                )
                              }
                            >
                              {({ attributes, listeners }) => (
                                <>
                                  {!readOnly && (
                                    <td className="w-7 px-1 text-center">
                                      <button
                                        type="button"
                                        aria-label={`Drag ${task.title}`}
                                        {...attributes}
                                        {...listeners}
                                        onClick={(e) => e.stopPropagation()}
                                        className="inline-flex size-5 cursor-grab items-center justify-center rounded text-muted-foreground hover:text-foreground active:cursor-grabbing"
                                      >
                                        <GripVertical className="size-3.5" />
                                      </button>
                                    </td>
                                  )}
                                  {row.getVisibleCells().map((cell) => (
                                    <td key={cell.id} className="px-2 py-1">
                                      {flexRender(
                                        cell.column.columnDef.cell,
                                        cell.getContext()
                                      )}
                                    </td>
                                  ))}
                                </>
                              )}
                            </SortableWbsTableRow>
                          );
                        })}
                      </tbody>
                    </SortableContext>
                  </table>
                </DndContext>
              </div>
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel defaultSize={58} minSize={30}>
              {renderTimelinePane()}
            </ResizablePanel>
          </ResizablePanelGroup>
        )}
      </div>
    </div>
  );
};

export default GanttChart;
