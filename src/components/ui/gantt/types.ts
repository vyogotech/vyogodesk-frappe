import type { z } from 'zod';
import type { GanttCommandSchema } from './schema';

export type GanttDependencyType = 'FS' | 'SS' | 'FF' | 'SF';

export type GanttZoom = 'day' | 'week' | 'month' | 'quarter';

export interface GanttTask {
  id: string;
  parentId?: string | null;
  isGroup?: boolean;
  title: string;
  /** ISO `YYYY-MM-DD` start date. */
  start: string;
  /** ISO `YYYY-MM-DD` inclusive end date. */
  end: string;
  /** Calendar duration in days (`0` for milestones, `>= 1` for tasks). */
  durationDays?: number;
  /** Completion percentage (`0..100`). */
  progress: number;
  isMilestone?: boolean;
  status?: string;
  baselineStart?: string;
  baselineEnd?: string;
  assignee?: string;
  meta?: Record<string, unknown>;
}

export interface GanttDependency {
  id: string;
  fromTaskId: string;
  toTaskId: string;
  type: GanttDependencyType;
  lagDays?: number;
}

export interface GanttAiTaskDiff {
  taskId: string;
  status: 'added' | 'shifted' | 'removed';
  previousTask?: GanttTask;
}

export interface GanttHistorySnapshot {
  tasks: GanttTask[];
  dependencies: GanttDependency[];
  dirtyTaskIds: string[];
  deletedTaskIds: string[];
  aiDiffs: Record<string, GanttAiTaskDiff>;
}

export interface GanttState {
  tasks: GanttTask[];
  dependencies: GanttDependency[];
  zoom: GanttZoom;
  showBaseline: boolean;
  showCriticalPath: boolean;
  selectedTaskIds: string[];
  collapsedGroupIds: string[];
  dirtyTaskIds: string[];
  deletedTaskIds: string[];
  aiDiffs: Record<string, GanttAiTaskDiff>;
  history: {
    past: GanttHistorySnapshot[];
    future: GanttHistorySnapshot[];
  };
}

export interface GanttCriticalPathResult {
  criticalTaskIds: string[];
  criticalDependencyIds: string[];
  floatByTaskId: Record<string, number>;
  projectDurationDays: number;
}

export interface GanttValidationIssue {
  taskId: string;
  message: string;
}

export interface GanttSavePayload {
  tasks: GanttTask[];
  dirtyTasks: GanttTask[];
  deletedTaskIds: string[];
  dependencies: GanttDependency[];
}

export interface GanttDataAdapter {
  load?: () => Promise<{ tasks: GanttTask[]; dependencies?: GanttDependency[] }>;
  save?: (
    payload: GanttSavePayload
  ) => Promise<{ tasks?: GanttTask[]; dependencies?: GanttDependency[] } | void>;
  validate?: (
    tasks: readonly GanttTask[],
    dependencies: readonly GanttDependency[]
  ) => GanttValidationIssue[] | Promise<GanttValidationIssue[]>;
  onTaskOpen?: (task: GanttTask) => void;
}

export interface GanttAiSnapshot {
  taskCount: number;
  dateSpan: { start: string; end: string } | null;
  criticalPathTaskIds: string[];
  delayedTasks: Array<{ id: string; title: string; varianceDays: number }>;
  selectedTaskIds: string[];
  dirtyCount: number;
  pendingAiDiffCount: number;
}

export type GanttCommand = z.infer<typeof GanttCommandSchema>;
