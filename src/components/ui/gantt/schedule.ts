import { addDays, differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { GanttCommandSchema } from './schema';
import type {
  GanttAiSnapshot,
  GanttAiTaskDiff,
  GanttCommand,
  GanttCriticalPathResult,
  GanttDependency,
  GanttHistorySnapshot,
  GanttState,
  GanttTask,
  GanttZoom,
} from './types';

const MAX_HISTORY_FRAMES = 50;

export function toIsoDateString(raw: string | Date | undefined, fallback?: string): string {
  if (!raw) return fallback ?? format(new Date(), 'yyyy-MM-dd');
  if (raw instanceof Date) {
    return isValid(raw) ? format(raw, 'yyyy-MM-dd') : (fallback ?? format(new Date(), 'yyyy-MM-dd'));
  }
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const parsed = parseISO(str);
  if (isValid(parsed)) {
    return format(parsed, 'yyyy-MM-dd');
  }
  const native = new Date(str);
  if (isValid(native)) {
    return format(native, 'yyyy-MM-dd');
  }
  return fallback ?? format(new Date(), 'yyyy-MM-dd');
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const parsed = parseISO(toIsoDateString(isoDate));
  return format(addDays(parsed, deltaDays), 'yyyy-MM-dd');
}

export function computeTaskDurationDays(
  start: string,
  end: string,
  isMilestone?: boolean
): number {
  if (isMilestone) return 0;
  const s = parseISO(toIsoDateString(start));
  const e = parseISO(toIsoDateString(end, start));
  const diff = differenceInCalendarDays(e, s) + 1;
  return Math.max(1, diff);
}

/**
 * Positive variance means behind baseline (delayed by `+N` days);
 * negative variance means ahead of baseline (`-N` days); `null` when no baseline is set.
 */
export function computeBaselineVarianceDays(task: GanttTask): number | null {
  if (!task.baselineEnd) return null;
  const actualEnd = parseISO(toIsoDateString(task.end));
  const baseEnd = parseISO(toIsoDateString(task.baselineEnd));
  if (!isValid(actualEnd) || !isValid(baseEnd)) return null;
  return differenceInCalendarDays(actualEnd, baseEnd);
}

function cloneTask(task: GanttTask): GanttTask {
  return {
    ...task,
    ...(task.meta ? { meta: { ...task.meta } } : {}),
  };
}

function cloneDependency(dep: GanttDependency): GanttDependency {
  return { ...dep };
}

function cloneAiDiffs(diffs: Record<string, GanttAiTaskDiff>): Record<string, GanttAiTaskDiff> {
  const out: Record<string, GanttAiTaskDiff> = {};
  for (const [k, d] of Object.entries(diffs)) {
    out[k] = {
      ...d,
      ...(d.previousTask ? { previousTask: cloneTask(d.previousTask) } : {}),
    };
  }
  return out;
}

function captureSnapshot(state: GanttState): GanttHistorySnapshot {
  return {
    tasks: state.tasks.map(cloneTask),
    dependencies: state.dependencies.map(cloneDependency),
    dirtyTaskIds: [...state.dirtyTaskIds],
    deletedTaskIds: [...state.deletedTaskIds],
    aiDiffs: cloneAiDiffs(state.aiDiffs),
  };
}

export function getPendingRemovedTaskIds(
  aiDiffs: Record<string, GanttAiTaskDiff>
): Set<string> {
  const set = new Set<string>();
  for (const diff of Object.values(aiDiffs)) {
    if (diff.status === 'removed') {
      set.add(diff.taskId);
    }
  }
  return set;
}

function normalizeTaskDates(task: GanttTask): GanttTask {
  const start = toIsoDateString(task.start);
  const rawEnd = toIsoDateString(task.end, start);
  if (task.isMilestone) {
    return {
      ...task,
      start,
      end: start,
      durationDays: 0,
      progress: Math.max(0, Math.min(100, Math.round(task.progress ?? 0))),
    };
  }
  const end = rawEnd < start ? start : rawEnd;
  return {
    ...task,
    start,
    end,
    durationDays: computeTaskDurationDays(start, end, false),
    progress: Math.max(0, Math.min(100, Math.round(task.progress ?? 0))),
  };
}

/**
 * Bottom-up WBS rollup for parent/group tasks:
 * - `start` = earliest active child start
 * - `end` = latest active child end
 * - `durationDays` = inclusive span from earliest start to latest end
 * - `progress` = duration-weighted `% Complete` across active children
 */
export function recalculateWbsRollups(
  tasks: readonly GanttTask[],
  excludedIds?: ReadonlySet<string>
): GanttTask[] {
  if (tasks.length === 0) return [];
  const taskMap = new Map<string, GanttTask>();
  const childrenByParent = new Map<string, string[]>();

  for (const raw of tasks) {
    const norm = normalizeTaskDates(cloneTask(raw));
    taskMap.set(norm.id, norm);
  }

  for (const t of taskMap.values()) {
    if (excludedIds?.has(t.id)) continue;
    if (t.parentId && taskMap.has(t.parentId) && t.parentId !== t.id) {
      const list = childrenByParent.get(t.parentId) ?? [];
      list.push(t.id);
      childrenByParent.set(t.parentId, list);
    }
  }

  const visited = new Set<string>();
  const visiting = new Set<string>();

  const rollup = (taskId: string): GanttTask | undefined => {
    const task = taskMap.get(taskId);
    if (!task) return undefined;
    if (visited.has(taskId) || visiting.has(taskId)) return task;

    visiting.add(taskId);
    const childIds = childrenByParent.get(taskId) ?? [];
    if (childIds.length > 0) {
      const rolledChildren: GanttTask[] = [];
      for (const cid of childIds) {
        const c = rollup(cid);
        if (c && !excludedIds?.has(c.id)) {
          rolledChildren.push(c);
        }
      }

      if (rolledChildren.length > 0) {
        let minStart = rolledChildren[0].start;
        let maxEnd = rolledChildren[0].end;
        let weightedProgressSum = 0;
        let weightSum = 0;

        for (const child of rolledChildren) {
          if (child.start < minStart) minStart = child.start;
          if (child.end > maxEnd) maxEnd = child.end;
          const weight = Math.max(1, child.durationDays ?? computeTaskDurationDays(child.start, child.end, child.isMilestone));
          weightedProgressSum += weight * child.progress;
          weightSum += weight;
        }

        const rolled: GanttTask = {
          ...task,
          isGroup: true,
          start: minStart,
          end: maxEnd,
          durationDays: computeTaskDurationDays(minStart, maxEnd, false),
          progress: weightSum > 0 ? Math.round(weightedProgressSum / weightSum) : 0,
        };
        taskMap.set(taskId, rolled);
      }
    }
    visiting.delete(taskId);
    visited.add(taskId);
    return taskMap.get(taskId);
  };

  for (const t of tasks) {
    rollup(t.id);
  }

  return tasks.map((t) => taskMap.get(t.id)!);
}

/** Topological ordering over tasks & dependencies (breaks cycles deterministically). */
function topologicalOrder(
  taskIds: readonly string[],
  dependencies: readonly GanttDependency[]
): string[] {
  const validSet = new Set(taskIds);
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const id of taskIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }

  for (const dep of dependencies) {
    if (!validSet.has(dep.fromTaskId) || !validSet.has(dep.toTaskId)) continue;
    if (dep.fromTaskId === dep.toTaskId) continue;
    adj.get(dep.fromTaskId)!.push(dep.toTaskId);
    inDegree.set(dep.toTaskId, (inDegree.get(dep.toTaskId) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const id of taskIds) {
    if ((inDegree.get(id) ?? 0) === 0) {
      queue.push(id);
    }
  }

  const ordered: string[] = [];
  const seen = new Set<string>();

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (seen.has(curr)) continue;
    seen.add(curr);
    ordered.push(curr);
    for (const next of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  // Append any remaining nodes involved in cycles in original order so we never hang or drop tasks
  for (const id of taskIds) {
    if (!seen.has(id)) {
      ordered.push(id);
    }
  }

  return ordered;
}

/** Computes minimum allowed ISO start date of `toTask` enforced by `dep` from `fromTask`. */
function computeRequiredSuccessorStart(
  fromTask: GanttTask,
  toTask: GanttTask,
  dep: GanttDependency
): string {
  const lag = dep.lagDays ?? 0;
  const toSpan = toTask.isMilestone
    ? 0
    : Math.max(0, computeTaskDurationDays(toTask.start, toTask.end, false) - 1);

  switch (dep.type) {
    case 'SS':
      return shiftIsoDate(fromTask.start, lag);
    case 'FF': {
      const minEnd = shiftIsoDate(fromTask.end, lag);
      return shiftIsoDate(minEnd, -toSpan);
    }
    case 'SF': {
      const minEnd = shiftIsoDate(fromTask.start, lag);
      return shiftIsoDate(minEnd, -toSpan);
    }
    case 'FS':
    default:
      return shiftIsoDate(fromTask.end, 1 + lag);
  }
}

/**
 * Calculates the Critical Path Method (CPM) zero-float schedule path across active leaf tasks.
 */
export function computeCriticalPath(
  tasks: readonly GanttTask[],
  dependencies: readonly GanttDependency[],
  excludedIds?: ReadonlySet<string>
): GanttCriticalPathResult {
  const parentIds = new Set<string>();
  for (const t of tasks) {
    if (!excludedIds?.has(t.id) && t.parentId) {
      parentIds.add(t.parentId);
    }
  }

  const leafTasks = tasks.filter(
    (t) => !excludedIds?.has(t.id) && !t.isGroup && !parentIds.has(t.id)
  );

  if (leafTasks.length === 0) {
    return {
      criticalTaskIds: [],
      criticalDependencyIds: [],
      floatByTaskId: {},
      projectDurationDays: 0,
    };
  }

  const leafById = new Map(leafTasks.map((t) => [t.id, t]));
  const leafIds = leafTasks.map((t) => t.id);
  const validDeps = dependencies.filter(
    (d) => leafById.has(d.fromTaskId) && leafById.has(d.toTaskId) && d.fromTaskId !== d.toTaskId
  );

  const order = topologicalOrder(leafIds, validDeps);

  let minProjectStart = leafTasks[0].start;
  for (const t of leafTasks) {
    if (t.start < minProjectStart) minProjectStart = t.start;
  }
  const baseDate = parseISO(minProjectStart);

  const durationOf = (t: GanttTask): number =>
    t.isMilestone ? 0 : Math.max(1, computeTaskDurationDays(t.start, t.end, false));

  const incomingByTask = new Map<string, GanttDependency[]>();
  const outgoingByTask = new Map<string, GanttDependency[]>();
  for (const id of leafIds) {
    incomingByTask.set(id, []);
    outgoingByTask.set(id, []);
  }
  for (const d of validDeps) {
    incomingByTask.get(d.toTaskId)!.push(d);
    outgoingByTask.get(d.fromTaskId)!.push(d);
  }

  // Forward pass: ES and EF (in day offsets from minProjectStart)
  const es = new Map<string, number>();
  const ef = new Map<string, number>();

  for (const id of order) {
    const task = leafById.get(id)!;
    const dur = durationOf(task);
    const scheduledStartOffset = Math.max(
      0,
      differenceInCalendarDays(parseISO(task.start), baseDate)
    );
    let earliest = scheduledStartOffset;

    for (const dep of incomingByTask.get(id) ?? []) {
      const predEs = es.get(dep.fromTaskId);
      const predEf = ef.get(dep.fromTaskId);
      if (predEs === undefined || predEf === undefined) continue;
      const lag = dep.lagDays ?? 0;
      let candidate = 0;
      switch (dep.type) {
        case 'SS':
          candidate = predEs + lag;
          break;
        case 'FF':
          candidate = predEf + lag - dur;
          break;
        case 'SF':
          candidate = predEs + lag - dur;
          break;
        case 'FS':
        default:
          candidate = predEf + lag;
          break;
      }
      if (candidate > earliest) {
        earliest = candidate;
      }
    }

    es.set(id, earliest);
    ef.set(id, earliest + dur);
  }

  let projectEf = 0;
  for (const val of ef.values()) {
    if (val > projectEf) projectEf = val;
  }

  // Backward pass: LF and LS
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();

  for (let i = order.length - 1; i >= 0; i -= 1) {
    const id = order[i];
    const task = leafById.get(id)!;
    const dur = durationOf(task);
    const outgoing = outgoingByTask.get(id) ?? [];

    let latestFinish = projectEf;
    if (outgoing.length > 0) {
      for (const dep of outgoing) {
        const succLs = ls.get(dep.toTaskId);
        const succLf = lf.get(dep.toTaskId);
        if (succLs === undefined || succLf === undefined) continue;
        const lag = dep.lagDays ?? 0;
        let candidateLf = projectEf;
        switch (dep.type) {
          case 'SS':
            candidateLf = succLs - lag + dur;
            break;
          case 'FF':
            candidateLf = succLf - lag;
            break;
          case 'SF':
            candidateLf = succLf - lag + dur;
            break;
          case 'FS':
          default:
            candidateLf = succLs - lag;
            break;
        }
        if (candidateLf < latestFinish) {
          latestFinish = candidateLf;
        }
      }
    }

    lf.set(id, latestFinish);
    ls.set(id, latestFinish - dur);
  }

  const floatByTaskId: Record<string, number> = {};
  const criticalTaskSet = new Set<string>();

  for (const id of leafIds) {
    const floatDays = (ls.get(id) ?? 0) - (es.get(id) ?? 0);
    floatByTaskId[id] = floatDays;
    if (floatDays <= 0) {
      criticalTaskSet.add(id);
    }
  }

  const criticalDependencyIds: string[] = [];
  for (const dep of validDeps) {
    if (!criticalTaskSet.has(dep.fromTaskId) || !criticalTaskSet.has(dep.toTaskId)) continue;
    const predEf = ef.get(dep.fromTaskId) ?? 0;
    const predEs = es.get(dep.fromTaskId) ?? 0;
    const succEs = es.get(dep.toTaskId) ?? 0;
    const succEf = ef.get(dep.toTaskId) ?? 0;
    const lag = dep.lagDays ?? 0;

    const isDriving =
      (dep.type === 'FS' && predEf + lag === succEs) ||
      (dep.type === 'SS' && predEs + lag === succEs) ||
      (dep.type === 'FF' && predEf + lag === succEf) ||
      (dep.type === 'SF' && predEs + lag === succEf);

    if (isDriving) {
      criticalDependencyIds.push(dep.id);
    }
  }

  return {
    criticalTaskIds: Array.from(criticalTaskSet),
    criticalDependencyIds,
    floatByTaskId,
    projectDurationDays: projectEf,
  };
}

export interface CreateGanttStateInit {
  tasks?: readonly GanttTask[];
  dependencies?: readonly GanttDependency[];
  zoom?: GanttZoom;
  showBaseline?: boolean;
  showCriticalPath?: boolean;
  collapsedGroupIds?: readonly string[];
}

export function createGanttState(init?: CreateGanttStateInit): GanttState {
  const tasks = recalculateWbsRollups(init?.tasks ?? []);
  const dependencies = (init?.dependencies ?? []).map(cloneDependency);

  return {
    tasks,
    dependencies,
    zoom: init?.zoom ?? 'week',
    showBaseline: init?.showBaseline ?? true,
    showCriticalPath: init?.showCriticalPath ?? false,
    selectedTaskIds: [],
    collapsedGroupIds: [...(init?.collapsedGroupIds ?? [])],
    dirtyTaskIds: [],
    deletedTaskIds: [],
    aiDiffs: {},
    history: {
      past: [],
      future: [],
    },
  };
}

function collectDescendantTaskIds(
  tasks: readonly GanttTask[],
  rootIds: ReadonlySet<string>
): Set<string> {
  const all = new Set<string>(rootIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of tasks) {
      if (t.parentId && all.has(t.parentId) && !all.has(t.id)) {
        all.add(t.id);
        changed = true;
      }
    }
  }
  return all;
}

export interface ApplyGanttCommandsOptions {
  /** When `'ai'`, executes all commands as a single atomic undo frame and records schedule diffs. */
  source?: 'user' | 'ai';
}

export function applyGanttCommands(
  state: GanttState,
  rawCommands: GanttCommand | readonly GanttCommand[],
  options?: ApplyGanttCommandsOptions
): GanttState {
  const commandList = Array.isArray(rawCommands) ? rawCommands : [rawCommands as GanttCommand];
  if (commandList.length === 0) return state;

  const parsedCommands = commandList.map((cmd) => GanttCommandSchema.parse(cmd));
  const isAi = options?.source === 'ai';

  if (parsedCommands.length === 1 && parsedCommands[0].type === 'undo') {
    const past = state.history.past;
    if (past.length === 0) return state;
    const prev = past[past.length - 1];
    const currentSnap = captureSnapshot(state);
    return {
      ...state,
      tasks: prev.tasks,
      dependencies: prev.dependencies,
      dirtyTaskIds: prev.dirtyTaskIds,
      deletedTaskIds: prev.deletedTaskIds,
      aiDiffs: prev.aiDiffs,
      history: {
        past: past.slice(0, -1),
        future: [currentSnap, ...state.history.future].slice(0, MAX_HISTORY_FRAMES),
      },
    };
  }

  if (parsedCommands.length === 1 && parsedCommands[0].type === 'redo') {
    const future = state.history.future;
    if (future.length === 0) return state;
    const [nextSnap, ...restFuture] = future;
    const currentSnap = captureSnapshot(state);
    return {
      ...state,
      tasks: nextSnap.tasks,
      dependencies: nextSnap.dependencies,
      dirtyTaskIds: nextSnap.dirtyTaskIds,
      deletedTaskIds: nextSnap.deletedTaskIds,
      aiDiffs: nextSnap.aiDiffs,
      history: {
        past: [...state.history.past, currentSnap].slice(-MAX_HISTORY_FRAMES),
        future: restFuture,
      },
    };
  }

  const preBatchSnapshot = captureSnapshot(state);

  let tasks = state.tasks.map(cloneTask);
  let dependencies = state.dependencies.map(cloneDependency);
  const dirtySet = new Set<string>(state.dirtyTaskIds);
  const deletedSet = new Set<string>(state.deletedTaskIds);
  let aiDiffs = cloneAiDiffs(state.aiDiffs);
  let mutated = false;

  const markTaskShiftedByAi = (beforeTask: GanttTask, afterTask: GanttTask) => {
    if (!isAi) return;
    const existing = aiDiffs[beforeTask.id];
    if (existing?.status === 'added') return;
    const baseline = existing?.previousTask ?? cloneTask(beforeTask);
    if (
      baseline.start === afterTask.start &&
      baseline.end === afterTask.end &&
      baseline.progress === afterTask.progress &&
      baseline.title === afterTask.title &&
      baseline.parentId === afterTask.parentId
    ) {
      delete aiDiffs[beforeTask.id];
      return;
    }
    aiDiffs[beforeTask.id] = {
      taskId: beforeTask.id,
      status: 'shifted',
      previousTask: baseline,
    };
  };

  const cascadeFromMovedTasks = (
    movedIds: ReadonlySet<string>,
    beforeMoveMap: ReadonlyMap<string, GanttTask>,
    deltaDaysHint: number
  ) => {
    const pendingRemoved = getPendingRemovedTaskIds(aiDiffs);
    const activeTasks = tasks.filter((t) => !pendingRemoved.has(t.id));
    const order = topologicalOrder(
      activeTasks.map((t) => t.id),
      dependencies
    );
    const taskIdxById = new Map(tasks.map((t, idx) => [t.id, idx]));
    const touched = new Set<string>(movedIds);

    for (const currId of order) {
      if (movedIds.has(currId)) continue;
      const incoming = dependencies.filter(
        (d) => d.toTaskId === currId && touched.has(d.fromTaskId)
      );
      if (incoming.length === 0) continue;

      const currIdx = taskIdxById.get(currId);
      if (currIdx === undefined) continue;
      const currTask = tasks[currIdx];
      if (currTask.isGroup) continue;

      // Compute required minimum start across ALL active predecessors of currTask
      const allIncoming = dependencies.filter(
        (d) => d.toTaskId === currId && !pendingRemoved.has(d.fromTaskId)
      );
      let maxRequiredStart: string | null = null;
      for (const dep of allIncoming) {
        const predIdx = taskIdxById.get(dep.fromTaskId);
        if (predIdx === undefined) continue;
        const reqStart = computeRequiredSuccessorStart(tasks[predIdx], currTask, dep);
        if (!maxRequiredStart || reqStart > maxRequiredStart) {
          maxRequiredStart = reqStart;
        }
      }

      if (!maxRequiredStart) continue;

      let shouldShiftTo: string | null = null;
      if (maxRequiredStart > currTask.start) {
        // Predecessor pushed past successor start -> push successor forward
        shouldShiftTo = maxRequiredStart;
      } else if (deltaDaysHint < 0) {
        // Predecessor pulled earlier -> if successor was previously tight against a moved predecessor, pull in up to maxRequiredStart
        const wasTightBefore = incoming.some((dep) => {
          const prevPred = beforeMoveMap.get(dep.fromTaskId);
          if (!prevPred) return false;
          const prevReq = computeRequiredSuccessorStart(prevPred, currTask, dep);
          return prevReq === currTask.start;
        });
        if (wasTightBefore && maxRequiredStart < currTask.start) {
          shouldShiftTo = maxRequiredStart;
        }
      }

      if (shouldShiftTo && shouldShiftTo !== currTask.start) {
        const shiftDelta = differenceInCalendarDays(
          parseISO(shouldShiftTo),
          parseISO(currTask.start)
        );
        const beforeSucc = cloneTask(currTask);
        const updatedSucc: GanttTask = normalizeTaskDates({
          ...currTask,
          start: shiftIsoDate(currTask.start, shiftDelta),
          end: currTask.isMilestone
            ? shiftIsoDate(currTask.start, shiftDelta)
            : shiftIsoDate(currTask.end, shiftDelta),
        });
        tasks[currIdx] = updatedSucc;
        dirtySet.add(currId);
        touched.add(currId);
        markTaskShiftedByAi(beforeSucc, updatedSucc);
      }
    }
  };

  for (const cmd of parsedCommands) {
    switch (cmd.type) {
      case 'upsertTasks': {
        let insertIdx = tasks.length;
        if (cmd.insertAfterTaskId) {
          const foundIdx = tasks.findIndex((t) => t.id === cmd.insertAfterTaskId);
          if (foundIdx >= 0) insertIdx = foundIdx + 1;
        }

        for (const incoming of cmd.tasks) {
          const existingIdx = tasks.findIndex((t) => t.id === incoming.id);
          const normalized = normalizeTaskDates({
            ...incoming,
            progress: incoming.progress ?? 0,
          });

          if (existingIdx >= 0) {
            const before = cloneTask(tasks[existingIdx]);
            const merged: GanttTask = normalizeTaskDates({
              ...before,
              ...normalized,
              ...(incoming.meta ? { meta: { ...before.meta, ...incoming.meta } } : {}),
            });
            tasks[existingIdx] = merged;
            dirtySet.add(merged.id);
            deletedSet.delete(merged.id);
            markTaskShiftedByAi(before, merged);
            mutated = true;
          } else {
            tasks.splice(insertIdx, 0, normalized);
            insertIdx += 1;
            dirtySet.add(normalized.id);
            deletedSet.delete(normalized.id);
            if (isAi) {
              aiDiffs[normalized.id] = {
                taskId: normalized.id,
                status: 'added',
              };
            }
            mutated = true;
          }
        }
        break;
      }

      case 'moveTask': {
        if (cmd.deltaDays === 0) break;
        const rootSet = new Set([cmd.taskId]);
        const targetIds = collectDescendantTaskIds(tasks, rootSet);
        const beforeMoveMap = new Map(tasks.map((t) => [t.id, cloneTask(t)]));
        const actuallyMoved = new Set<string>();

        const parentIds = new Set<string>();
        for (const t of tasks) {
          if (t.parentId) parentIds.add(t.parentId);
        }

        for (let i = 0; i < tasks.length; i += 1) {
          const task = tasks[i];
          if (!targetIds.has(task.id)) continue;
          // If moving a parent group, move its leaf descendants and let WBS rollup recompute parent dates
          if ((task.isGroup || parentIds.has(task.id)) && targetIds.size > 1) continue;
          const before = cloneTask(task);
          const nextStart = shiftIsoDate(task.start, cmd.deltaDays);
          const nextEnd = task.isMilestone
            ? nextStart
            : shiftIsoDate(task.end, cmd.deltaDays);
          const updated = normalizeTaskDates({
            ...task,
            start: nextStart,
            end: nextEnd,
          });
          tasks[i] = updated;
          dirtySet.add(task.id);
          actuallyMoved.add(task.id);
          markTaskShiftedByAi(before, updated);
          mutated = true;
        }

        if (mutated && (cmd.cascadeDependencies ?? true)) {
          cascadeFromMovedTasks(actuallyMoved, beforeMoveMap, cmd.deltaDays);
        }
        break;
      }

      case 'resizeTask': {
        const idx = tasks.findIndex((t) => t.id === cmd.taskId);
        if (idx < 0) break;
        const task = tasks[idx];
        if (task.isGroup) break;
        const before = cloneTask(task);
        let nextStart = cmd.start ? toIsoDateString(cmd.start, task.start) : task.start;
        let nextEnd = cmd.end ? toIsoDateString(cmd.end, task.end) : task.end;

        if (cmd.deltaDays !== undefined && cmd.deltaDays !== 0) {
          if (cmd.edge === 'start') {
            nextStart = shiftIsoDate(task.start, cmd.deltaDays);
            if (nextStart > nextEnd) nextStart = nextEnd;
          } else {
            nextEnd = shiftIsoDate(task.end, cmd.deltaDays);
            if (nextEnd < nextStart) nextEnd = nextStart;
          }
        }
        if (nextEnd < nextStart) {
          nextEnd = nextStart;
        }

        const updated = normalizeTaskDates({
          ...task,
          isMilestone: task.isMilestone && nextStart === nextEnd ? true : false,
          start: nextStart,
          end: nextEnd,
        });
        tasks[idx] = updated;
        dirtySet.add(task.id);
        markTaskShiftedByAi(before, updated);

        // Cascade FS/FF successors if end date moved later
        const endShift = differenceInCalendarDays(parseISO(updated.end), parseISO(before.end));
        if (endShift !== 0) {
          const beforeMap = new Map([[before.id, before]]);
          cascadeFromMovedTasks(new Set([updated.id]), beforeMap, endShift);
        }
        mutated = true;
        break;
      }

      case 'deleteTasks': {
        const targetIds = collectDescendantTaskIds(tasks, new Set(cmd.taskIds));
        if (targetIds.size === 0) break;

        if (isAi) {
          const removeNow = new Set<string>();
          for (const task of tasks) {
            if (!targetIds.has(task.id)) continue;
            const existing = aiDiffs[task.id];
            if (existing?.status === 'added') {
              removeNow.add(task.id);
              delete aiDiffs[task.id];
              dirtySet.delete(task.id);
            } else {
              aiDiffs[task.id] = {
                taskId: task.id,
                status: 'removed',
                previousTask: existing?.previousTask ?? cloneTask(task),
              };
            }
            mutated = true;
          }
          if (removeNow.size > 0) {
            tasks = tasks.filter((t) => !removeNow.has(t.id));
            dependencies = dependencies.filter(
              (d) => !removeNow.has(d.fromTaskId) && !removeNow.has(d.toTaskId)
            );
          }
        } else {
          const beforeLen = tasks.length;
          for (const id of targetIds) {
            const wasAiAdd = aiDiffs[id]?.status === 'added';
            delete aiDiffs[id];
            dirtySet.delete(id);
            if (!wasAiAdd) {
              deletedSet.add(id);
            }
          }
          tasks = tasks.filter((t) => !targetIds.has(t.id));
          dependencies = dependencies.filter(
            (d) => !targetIds.has(d.fromTaskId) && !targetIds.has(d.toTaskId)
          );
          if (tasks.length !== beforeLen) {
            mutated = true;
          }
        }
        break;
      }

      case 'addDependency': {
        if (cmd.fromTaskId === cmd.toTaskId) break;
        const linkType = cmd.linkType ?? 'FS';
        const dup = dependencies.some(
          (d) =>
            d.fromTaskId === cmd.fromTaskId &&
            d.toTaskId === cmd.toTaskId &&
            d.type === linkType
        );
        if (dup) break;
        const id =
          cmd.id ?? `dep-${cmd.fromTaskId}-${cmd.toTaskId}-${linkType}`;
        dependencies.push({
          id,
          fromTaskId: cmd.fromTaskId,
          toTaskId: cmd.toTaskId,
          type: linkType,
          ...(cmd.lagDays !== undefined ? { lagDays: cmd.lagDays } : {}),
        });
        dirtySet.add(cmd.toTaskId);
        mutated = true;
        break;
      }

      case 'removeDependency': {
        const beforeLen = dependencies.length;
        dependencies = dependencies.filter((d) => {
          if (cmd.dependencyId && d.id === cmd.dependencyId) {
            dirtySet.add(d.toTaskId);
            return false;
          }
          if (
            cmd.fromTaskId &&
            cmd.toTaskId &&
            d.fromTaskId === cmd.fromTaskId &&
            d.toTaskId === cmd.toTaskId
          ) {
            dirtySet.add(d.toTaskId);
            return false;
          }
          return true;
        });
        if (dependencies.length !== beforeLen) {
          mutated = true;
        }
        break;
      }

      case 'setProgress': {
        const idx = tasks.findIndex((t) => t.id === cmd.taskId);
        if (idx < 0) break;
        const before = cloneTask(tasks[idx]);
        const clamped = Math.max(0, Math.min(100, Math.round(cmd.progress)));
        const updated: GanttTask = {
          ...before,
          progress: clamped,
        };
        tasks[idx] = updated;
        dirtySet.add(updated.id);
        markTaskShiftedByAi(before, updated);
        mutated = true;
        break;
      }

      case 'indentTask': {
        const idx = tasks.findIndex((t) => t.id === cmd.taskId);
        if (idx <= 0) break;
        const current = tasks[idx];
        // Find nearest preceding sibling at the same parent level
        let candidateParent: GanttTask | undefined;
        for (let p = idx - 1; p >= 0; p -= 1) {
          if ((tasks[p].parentId ?? null) === (current.parentId ?? null)) {
            candidateParent = tasks[p];
            break;
          }
        }
        if (!candidateParent || candidateParent.id === current.id) break;
        const before = cloneTask(current);
        const updated: GanttTask = { ...current, parentId: candidateParent.id };
        tasks[idx] = updated;
        const pIdx = tasks.findIndex((t) => t.id === candidateParent!.id);
        if (pIdx >= 0) {
          tasks[pIdx] = { ...tasks[pIdx], isGroup: true };
          dirtySet.add(tasks[pIdx].id);
        }
        dirtySet.add(updated.id);
        markTaskShiftedByAi(before, updated);
        mutated = true;
        break;
      }

      case 'outdentTask': {
        const idx = tasks.findIndex((t) => t.id === cmd.taskId);
        if (idx < 0) break;
        const current = tasks[idx];
        if (!current.parentId) break;
        const parentTask = tasks.find((t) => t.id === current.parentId);
        const before = cloneTask(current);
        const nextParentId = parentTask?.parentId ?? null;
        const updated: GanttTask = {
          ...current,
          parentId: nextParentId,
        };
        tasks[idx] = updated;
        dirtySet.add(updated.id);
        markTaskShiftedByAi(before, updated);
        mutated = true;
        break;
      }

      case 'reorderTask': {
        const fromIdx = tasks.findIndex((t) => t.id === cmd.taskId);
        if (fromIdx < 0) break;
        const [moved] = tasks.splice(fromIdx, 1);
        let destIdx = tasks.length;
        if (cmd.targetTaskId) {
          const targetIdx = tasks.findIndex((t) => t.id === cmd.targetTaskId);
          if (targetIdx >= 0) {
            destIdx = cmd.position === 'before' ? targetIdx : targetIdx + 1;
          }
        } else if (cmd.toIndex !== undefined) {
          destIdx = Math.max(0, Math.min(tasks.length, cmd.toIndex));
        }
        tasks.splice(destIdx, 0, moved);
        dirtySet.add(moved.id);
        mutated = true;
        break;
      }

      case 'captureBaseline': {
        const filterSet = cmd.taskIds ? new Set(cmd.taskIds) : null;
        for (let i = 0; i < tasks.length; i += 1) {
          const t = tasks[i];
          if (filterSet && !filterSet.has(t.id)) continue;
          tasks[i] = {
            ...t,
            baselineStart: t.start,
            baselineEnd: t.end,
          };
          dirtySet.add(t.id);
          mutated = true;
        }
        break;
      }

      case 'acceptAiChanges': {
        const diffs = Object.values(aiDiffs);
        if (diffs.length === 0) break;
        const finalizeRemoved = new Set<string>();
        for (const d of diffs) {
          if (d.status === 'removed') {
            finalizeRemoved.add(d.taskId);
            dirtySet.delete(d.taskId);
            deletedSet.add(d.taskId);
          } else {
            dirtySet.add(d.taskId);
          }
        }
        if (finalizeRemoved.size > 0) {
          tasks = tasks.filter((t) => !finalizeRemoved.has(t.id));
          dependencies = dependencies.filter(
            (dep) => !finalizeRemoved.has(dep.fromTaskId) && !finalizeRemoved.has(dep.toTaskId)
          );
        }
        aiDiffs = {};
        mutated = true;
        break;
      }

      case 'revertAiChanges': {
        const diffs = Object.values(aiDiffs);
        if (diffs.length === 0) break;
        const addedIds = new Set<string>();
        for (const d of diffs) {
          if (d.status === 'added') {
            addedIds.add(d.taskId);
            dirtySet.delete(d.taskId);
          } else if (d.previousTask) {
            const idx = tasks.findIndex((t) => t.id === d.taskId);
            if (idx >= 0) {
              tasks[idx] = cloneTask(d.previousTask);
            } else {
              tasks.push(cloneTask(d.previousTask));
            }
          }
        }
        if (addedIds.size > 0) {
          tasks = tasks.filter((t) => !addedIds.has(t.id));
          dependencies = dependencies.filter(
            (dep) => !addedIds.has(dep.fromTaskId) && !addedIds.has(dep.toTaskId)
          );
        }
        aiDiffs = {};
        mutated = true;
        break;
      }

      case 'undo':
      case 'redo':
        break;
    }
  }

  if (!mutated) return state;

  const pendingRemoved = getPendingRemovedTaskIds(aiDiffs);
  const rolledTasks = recalculateWbsRollups(tasks, pendingRemoved);

  return {
    ...state,
    tasks: rolledTasks,
    dependencies,
    dirtyTaskIds: Array.from(dirtySet),
    deletedTaskIds: Array.from(deletedSet),
    aiDiffs,
    history: {
      past: [...state.history.past, preBatchSnapshot].slice(-MAX_HISTORY_FRAMES),
      future: [],
    },
  };
}

/** Builds a compact, token-efficient schedule summary snapshot for `AIPageContext`. */
export function buildGanttAiSnapshot(state: GanttState): GanttAiSnapshot {
  const pendingRemoved = getPendingRemovedTaskIds(state.aiDiffs);
  const activeTasks = state.tasks.filter((t) => !pendingRemoved.has(t.id));

  let dateSpan: { start: string; end: string } | null = null;
  if (activeTasks.length > 0) {
    let minStart = activeTasks[0].start;
    let maxEnd = activeTasks[0].end;
    for (const t of activeTasks) {
      if (t.start < minStart) minStart = t.start;
      if (t.end > maxEnd) maxEnd = t.end;
    }
    dateSpan = { start: minStart, end: maxEnd };
  }

  const cpm = computeCriticalPath(state.tasks, state.dependencies, pendingRemoved);

  const delayedTasks: Array<{ id: string; title: string; varianceDays: number }> = [];
  for (const t of activeTasks) {
    if (t.isGroup) continue;
    const variance = computeBaselineVarianceDays(t);
    if (variance !== null && variance > 0) {
      delayedTasks.push({
        id: t.id,
        title: t.title,
        varianceDays: variance,
      });
    }
  }

  return {
    taskCount: activeTasks.length,
    dateSpan,
    criticalPathTaskIds: cpm.criticalTaskIds,
    delayedTasks,
    selectedTaskIds: [...state.selectedTaskIds],
    dirtyCount: state.dirtyTaskIds.length + state.deletedTaskIds.length,
    pendingAiDiffCount: Object.keys(state.aiDiffs).length,
  };
}
