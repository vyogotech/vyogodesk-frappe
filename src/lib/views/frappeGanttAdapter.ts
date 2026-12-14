import type { DocTypeMeta, Document, FrappeFilter } from '../../core/types';
import type { ListFilter } from '../../controllers/ListController';
import { getFrappeClient, type FrappeClient } from '../api/client';
import { resolveGanttConfig, type GanttConfig } from './viewConfig';
import {
  toIsoDateString,
  type GanttDataAdapter,
  type GanttDependency,
  type GanttTask,
} from '../../components/ui/gantt';

function normalizeFrappeFilters(
  filters?: readonly ListFilter[] | readonly FrappeFilter[]
): FrappeFilter[] {
  if (!filters || filters.length === 0) return [];
  const out: FrappeFilter[] = [];
  for (const entry of filters) {
    if (Array.isArray(entry)) {
      out.push(entry as FrappeFilter);
    } else {
      const lf = entry as ListFilter;
      out.push([lf.fieldname, lf.operator, lf.value]);
    }
  }
  return out;
}

function isUnsavedTaskId(id: string): boolean {
  return id.startsWith('new-');
}

function parseTaskDependencies(
  taskId: string,
  rawDependsOn: unknown
): GanttDependency[] {
  if (!rawDependsOn) return [];
  const out: GanttDependency[] = [];

  if (Array.isArray(rawDependsOn)) {
    for (const item of rawDependsOn) {
      if (typeof item === 'string' && item.trim()) {
        const pred = item.trim();
        out.push({
          id: `dep-${pred}-${taskId}-FS`,
          fromTaskId: pred,
          toTaskId: taskId,
          type: 'FS',
        });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const pred =
          typeof rec.task === 'string'
            ? rec.task.trim()
            : typeof rec.fromTaskId === 'string'
              ? rec.fromTaskId.trim()
              : '';
        if (pred) {
          out.push({
            id: `dep-${pred}-${taskId}-FS`,
            fromTaskId: pred,
            toTaskId: taskId,
            type: 'FS',
          });
        }
      }
    }
    return out;
  }

  if (typeof rawDependsOn === 'string' && rawDependsOn.trim()) {
    // ERPNext `Task.depends_on_tasks` stores comma-separated task IDs (sometimes wrapped in commas)
    const parts = rawDependsOn
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const pred of parts) {
      out.push({
        id: `dep-${pred}-${taskId}-FS`,
        fromTaskId: pred,
        toTaskId: taskId,
        type: 'FS',
      });
    }
  }

  return out;
}

export interface FrappeDocTypeGanttAdapterOptions {
  doctype: string;
  meta?: DocTypeMeta | null;
  config?: GanttConfig;
  filters?: readonly ListFilter[] | readonly FrappeFilter[];
  pageLength?: number;
  client?: FrappeClient;
  onTaskOpen?: (task: GanttTask) => void;
  onSaved?: () => void;
}

/**
 * Default Frappe metadata-driven `GanttDataAdapter`:
 * - Auto-resolves start/end/title/parent/progress/status fields from `DocTypeMeta`
 * - Loads filtered records via `FrappeClient.getList(...)`
 * - Persists schedule edits, new tasks, and deletions via `set_value` / `insert` / `deleteDoc`
 */
export function createFrappeDocTypeGanttAdapter(
  options: FrappeDocTypeGanttAdapterOptions
): GanttDataAdapter {
  const getClient = (): FrappeClient => options.client ?? getFrappeClient();

  let cachedMeta: DocTypeMeta | null = options.meta ?? null;
  let cachedConfig: GanttConfig | null =
    options.config ?? (cachedMeta ? resolveGanttConfig(cachedMeta) : null);

  const ensureConfig = async (): Promise<{
    meta: DocTypeMeta | null;
    config: GanttConfig;
  }> => {
    if (!cachedMeta && !options.config) {
      try {
        const res = await getClient().getMeta(options.doctype);
        cachedMeta = res.meta;
      } catch {
        cachedMeta = null;
      }
    }
    if (!cachedConfig) {
      cachedConfig = resolveGanttConfig(cachedMeta);
    }
    return { meta: cachedMeta, config: cachedConfig };
  };

  return {
    onTaskOpen: options.onTaskOpen,

    async load() {
      const client = getClient();
      const { meta, config } = await ensureConfig();

      const fieldSet = new Set<string>(['name', config.startField]);
      if (config.endField) fieldSet.add(config.endField);
      if (config.titleField) fieldSet.add(config.titleField);
      if (config.parentField) fieldSet.add(config.parentField);
      if (config.isGroupField) fieldSet.add(config.isGroupField);
      if (config.progressField) fieldSet.add(config.progressField);
      if (config.statusField) fieldSet.add(config.statusField);
      if (config.isMilestoneField) fieldSet.add(config.isMilestoneField);
      if (config.assigneeField) fieldSet.add(config.assigneeField);

      const hasDependsOnTasks = Boolean(
        meta?.fields?.some((f) => f.fieldname === 'depends_on_tasks')
      );
      if (hasDependsOnTasks) {
        fieldSet.add('depends_on_tasks');
      }

      const { rows } = await client.getList<Record<string, unknown>>({
        doctype: options.doctype,
        fields: Array.from(fieldSet),
        filters: normalizeFrappeFilters(options.filters),
        pageLength: options.pageLength ?? 200,
        orderBy: `${config.startField} asc`,
      });

      const tasks: GanttTask[] = [];
      const dependencies: GanttDependency[] = [];

      for (let i = 0; i < rows.length; i += 1) {
        const rec = rows[i];
        const id = typeof rec.name === 'string' && rec.name ? rec.name : `task-${i + 1}`;
        const rawStart = rec[config.startField];
        const rawEnd = config.endField ? rec[config.endField] : rawStart;
        const start = toIsoDateString(
          typeof rawStart === 'string' ? rawStart : undefined
        );
        const end = toIsoDateString(
          typeof rawEnd === 'string' ? rawEnd : undefined,
          start
        );

        const rawTitle = rec[config.titleField];
        const title =
          typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : id;

        const rawProgress = config.progressField ? rec[config.progressField] : 0;
        const progressNum =
          typeof rawProgress === 'number'
            ? rawProgress
            : Number.parseFloat(String(rawProgress ?? '0'));

        const parentVal = config.parentField ? rec[config.parentField] : undefined;
        const isGroupVal = config.isGroupField ? rec[config.isGroupField] : undefined;
        const isMilestoneVal = config.isMilestoneField
          ? rec[config.isMilestoneField]
          : undefined;

        tasks.push({
          id,
          title,
          start,
          end: end < start ? start : end,
          progress: Number.isFinite(progressNum)
            ? Math.max(0, Math.min(100, Math.round(progressNum)))
            : 0,
          ...(typeof parentVal === 'string' && parentVal.trim()
            ? { parentId: parentVal.trim() }
            : {}),
          ...(isGroupVal === 1 || isGroupVal === true ? { isGroup: true } : {}),
          ...(isMilestoneVal === 1 || isMilestoneVal === true
            ? { isMilestone: true }
            : {}),
          ...(config.statusField && typeof rec[config.statusField] === 'string'
            ? { status: String(rec[config.statusField]) }
            : {}),
          ...(config.assigneeField && typeof rec[config.assigneeField] === 'string'
            ? { assignee: String(rec[config.assigneeField]) }
            : {}),
        });

        if (hasDependsOnTasks && rec.depends_on_tasks) {
          dependencies.push(...parseTaskDependencies(id, rec.depends_on_tasks));
        }
      }

      return { tasks, dependencies };
    },

    async save({ tasks, dirtyTasks, deletedTaskIds, dependencies }) {
      const client = getClient();
      const { config } = await ensureConfig();

      for (const delId of deletedTaskIds) {
        if (!isUnsavedTaskId(delId)) {
          await client.deleteDoc(options.doctype, delId);
        }
      }

      const idRemap = new Map<string, GanttTask>();

      for (const task of dirtyTasks) {
        const payload: Record<string, unknown> = {};
        if (config.startField !== 'creation' && config.startField !== 'modified') {
          payload[config.startField] = task.start;
        }
        if (
          config.endField &&
          config.endField !== 'creation' &&
          config.endField !== 'modified'
        ) {
          payload[config.endField] = task.end;
        }
        if (config.titleField && config.titleField !== 'name') {
          payload[config.titleField] = task.title;
        }
        if (config.progressField) {
          payload[config.progressField] = task.progress;
        }
        if (config.parentField) {
          payload[config.parentField] = task.parentId ?? '';
        }
        if (config.isGroupField && task.isGroup !== undefined) {
          payload[config.isGroupField] = task.isGroup ? 1 : 0;
        }
        if (config.isMilestoneField && task.isMilestone !== undefined) {
          payload[config.isMilestoneField] = task.isMilestone ? 1 : 0;
        }

        if (isUnsavedTaskId(task.id)) {
          const created = await client.call<Document>('frappe.client.insert', {
            doc: {
              doctype: options.doctype,
              ...payload,
            },
          });
          const savedName =
            typeof created?.name === 'string' && created.name ? created.name : task.id;
          idRemap.set(task.id, {
            ...task,
            id: savedName,
          });
        } else if (Object.keys(payload).length > 0) {
          await client.call('frappe.client.set_value', {
            doctype: options.doctype,
            name: task.id,
            fieldname: payload,
          });
        }
      }

      options.onSaved?.();

      const updatedTasks = tasks.map((t) => idRemap.get(t.id) ?? t);
      const updatedDeps = dependencies.map((d) => ({
        ...d,
        fromTaskId: idRemap.get(d.fromTaskId)?.id ?? d.fromTaskId,
        toTaskId: idRemap.get(d.toTaskId)?.id ?? d.toTaskId,
      }));
      return { tasks: updatedTasks, dependencies: updatedDeps };
    },
  };
}
