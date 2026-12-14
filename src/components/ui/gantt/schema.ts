import { z } from 'zod';

export const GanttTaskInputSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().nullable().optional(),
  isGroup: z.boolean().optional(),
  title: z.string().min(1),
  start: z.string().min(1),
  end: z.string().min(1),
  durationDays: z.number().int().min(0).optional(),
  progress: z.number().min(0).max(100).default(0),
  isMilestone: z.boolean().optional(),
  status: z.string().optional(),
  baselineStart: z.string().optional(),
  baselineEnd: z.string().optional(),
  assignee: z.string().optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export const GanttDependencyTypeSchema = z.enum(['FS', 'SS', 'FF', 'SF']);

export const GanttCommandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('upsertTasks'),
    tasks: z.array(GanttTaskInputSchema).min(1),
    insertAfterTaskId: z.string().optional(),
  }),
  z.object({
    type: z.literal('moveTask'),
    taskId: z.string().min(1),
    deltaDays: z.number().int(),
    cascadeDependencies: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('resizeTask'),
    taskId: z.string().min(1),
    edge: z.enum(['start', 'end']).optional(),
    deltaDays: z.number().int().optional(),
    start: z.string().optional(),
    end: z.string().optional(),
  }),
  z.object({
    type: z.literal('deleteTasks'),
    taskIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    type: z.literal('addDependency'),
    id: z.string().optional(),
    fromTaskId: z.string().min(1),
    toTaskId: z.string().min(1),
    linkType: GanttDependencyTypeSchema.optional(),
    lagDays: z.number().int().optional(),
  }),
  z.object({
    type: z.literal('removeDependency'),
    dependencyId: z.string().optional(),
    fromTaskId: z.string().optional(),
    toTaskId: z.string().optional(),
  }),
  z.object({
    type: z.literal('setProgress'),
    taskId: z.string().min(1),
    progress: z.number().min(0).max(100),
  }),
  z.object({
    type: z.literal('indentTask'),
    taskId: z.string().min(1),
  }),
  z.object({
    type: z.literal('outdentTask'),
    taskId: z.string().min(1),
  }),
  z.object({
    type: z.literal('reorderTask'),
    taskId: z.string().min(1),
    targetTaskId: z.string().optional(),
    position: z.enum(['before', 'after']).optional(),
    toIndex: z.number().int().min(0).optional(),
  }),
  z.object({
    type: z.literal('captureBaseline'),
    taskIds: z.array(z.string().min(1)).optional(),
  }),
  z.object({
    type: z.literal('acceptAiChanges'),
  }),
  z.object({
    type: z.literal('revertAiChanges'),
  }),
  z.object({
    type: z.literal('undo'),
  }),
  z.object({
    type: z.literal('redo'),
  }),
]);

export const GanttCommandBatchSchema = z.array(GanttCommandSchema);
