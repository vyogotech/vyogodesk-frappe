import { z } from 'zod';

export const GridRowInputSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().nullable().optional(),
  isGroup: z.boolean().optional(),
  values: z.record(z.string(), z.unknown()).default({}),
  formulas: z.record(z.string(), z.string()).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export const GridCellPatchSchema = z.object({
  rowId: z.string().min(1),
  colKey: z.string().min(1),
  value: z.unknown().optional(),
  formula: z.string().nullable().optional(),
});

export const GridCommandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('upsertRows'),
    rows: z.array(GridRowInputSchema).min(1),
    insertAfterRowId: z.string().optional(),
  }),
  z.object({
    type: z.literal('patchCells'),
    patches: z.array(GridCellPatchSchema).min(1),
  }),
  z.object({
    type: z.literal('deleteRows'),
    rowIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    type: z.literal('bulkAdjust'),
    colKey: z.string().min(1),
    mode: z.enum(['percent', 'delta', 'set']).default('percent'),
    amount: z.number().finite(),
    rowIds: z.array(z.string().min(1)).optional(),
    precision: z.number().int().min(0).max(8).optional(),
  }),
  z.object({
    type: z.literal('reorderRow'),
    rowId: z.string().min(1),
    targetRowId: z.string().min(1).optional(),
    position: z.enum(['before', 'after']).optional(),
    toIndex: z.number().int().min(0).optional(),
  }),
  z.object({
    type: z.literal('setColumnFormula'),
    colKey: z.string().min(1),
    formula: z.string().nullable(),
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

export const GridCommandBatchSchema = z.array(GridCommandSchema);
