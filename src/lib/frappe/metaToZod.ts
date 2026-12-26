import { z } from 'zod';
import type { DocField, DocPerm, DocTypeMeta } from '../../core/types';
import { isFieldAllowedByList } from '../../views/forms/wizardModel';
import { collectLayoutHiddenFields, evaluateFieldVisibility } from '../expr/dependsOn';
import { getPermissionSession, resolveFieldPermission, type PermissionContext } from '../perm/evaluate';
import { parseSelectOptionValues } from './selectOptions';

export type DocTypeZodMode = 'save' | 'prefill';

export interface DocTypeMetaToZodOptions {
  mode?: DocTypeZodMode;
  childMetas?: Record<string, DocTypeMeta>;
  overrides?: ReadonlyMap<string, Partial<DocField>>;
  docperms?: readonly DocPerm[];
  visibleFields?: readonly string[] | null;
  permissionContext?: Omit<PermissionContext, 'docperms'>;
}

const LAYOUT_FIELDTYPES = new Set<DocField['fieldtype']>([
  'Section Break',
  'Column Break',
  'Tab Break',
  'HTML',
  'Button',
  'Heading',
]);

/** Compile a Frappe `DocTypeMeta` (+ optional `childMetas`) into a reusable Zod schema. */
export function docTypeMetaToZod(
  meta: DocTypeMeta,
  options: DocTypeMetaToZodOptions = {}
): z.ZodType<Record<string, unknown>> {
  const mode = options.mode ?? 'save';
  const childMetas = options.childMetas ?? {};
  const overrides = options.overrides;
  const visibleSet = options.visibleFields ? new Set(options.visibleFields) : null;
  const sessionPerm = options.permissionContext ?? getPermissionSession();
  const permCtx: PermissionContext = {
    docperms: [...(options.docperms ?? [])],
    ...sessionPerm,
  };

  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of meta.fields) {
    if (LAYOUT_FIELDTYPES.has(field.fieldtype)) continue;
    const effectiveField = overrides?.get(field.fieldname)
      ? { ...field, ...overrides.get(field.fieldname) }
      : field;
    const baseSchema = fieldToZodSchema(effectiveField, childMetas, permCtx);
    shape[field.fieldname] = baseSchema.optional().nullable();
  }

  // `.passthrough()` preserves `name`, `doctype`, `docstatus`, `modified`, and custom fields.
  const objectSchema = z.object(shape).passthrough();

  if (mode === 'prefill') {
    return objectSchema;
  }

  return objectSchema.superRefine((doc, ctx) => {
    addDynamicValidationIssues(meta, doc, ctx, [], {
      childMetas,
      overrides,
      visibleSet,
      permCtx,
    });
  });
}

/** Convert Zod validation issues into a flat `Record<string, string>` keyed by dotted field path. */
export function zodIssuesToFieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '__root';
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

interface RefineContext {
  childMetas: Record<string, DocTypeMeta>;
  overrides?: ReadonlyMap<string, Partial<DocField>>;
  visibleSet: ReadonlySet<string> | null;
  permCtx: PermissionContext;
}

function addDynamicValidationIssues(
  meta: DocTypeMeta,
  doc: Record<string, unknown>,
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
  refine: RefineContext
): void {
  const layoutHidden = collectLayoutHiddenFields(meta.fields, doc);
  const applyOverrides = pathPrefix.length === 0 ? refine.overrides : undefined;
  const applyVisibleSet = pathPrefix.length === 0 ? refine.visibleSet : null;

  for (const field of meta.fields) {
    if (LAYOUT_FIELDTYPES.has(field.fieldtype)) continue;
    const effectiveField = applyOverrides?.get(field.fieldname)
      ? { ...field, ...applyOverrides.get(field.fieldname) }
      : field;
    const fieldPerm = resolveFieldPermission(effectiveField, refine.permCtx);
    if (!fieldPerm.visible || !fieldPerm.editable) continue;
    if (
      !isFieldAllowedByList(
        effectiveField,
        { name: '', doctype: meta.name, ...doc },
        applyVisibleSet
      )
    ) {
      continue;
    }

    const { hidden, reqd } = evaluateFieldVisibility(effectiveField, doc);
    if (hidden || layoutHidden.has(field.fieldname)) continue;

    const value = doc[field.fieldname];
    const label = effectiveField.label || field.fieldname;
    const isTable =
      effectiveField.fieldtype === 'Table' || effectiveField.fieldtype === 'Table MultiSelect';

    if (isTable) {
      const rows = Array.isArray(value) ? value : [];
      if (reqd && rows.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...pathPrefix, field.fieldname],
          message: `${label} is required`,
        });
        continue;
      }
      if (effectiveField.fieldtype === 'Table' && effectiveField.options) {
        const childMeta = refine.childMetas[effectiveField.options];
        if (childMeta?.fields) {
          rows.forEach((row, idx) => {
            if (!row || typeof row !== 'object') return;
            addDynamicValidationIssues(
              childMeta,
              row as Record<string, unknown>,
              ctx,
              [...pathPrefix, field.fieldname, idx],
              refine
            );
          });
        }
      }
      continue;
    }

    if (reqd && (value === undefined || value === null || value === '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...pathPrefix, field.fieldname],
        message: `${label} is required`,
      });
    }
  }
}

function fieldToZodSchema(
  field: DocField,
  childMetas: Record<string, DocTypeMeta>,
  permCtx: PermissionContext
): z.ZodTypeAny {
  switch (field.fieldtype) {
    case 'Int':
    case 'Long Int':
      return z.number().int();
    case 'Float':
    case 'Currency':
    case 'Percent':
    case 'Duration':
    case 'Rating':
      return z.number().finite();
    case 'Check':
      return z.union([z.boolean(), z.literal(0), z.literal(1)]);
    case 'Select': {
      const values = parseSelectOptionValues(field.options);
      if (values.length === 0) return z.string();
      return z.string().refine((v) => v === '' || values.includes(v), {
        message: `Must be one of: ${values.join(', ')}`,
      });
    }
    case 'JSON':
      return z.union([
        z.record(z.string(), z.unknown()),
        z.array(z.unknown()),
        z.string().refine(isValidJsonOrEmpty, { message: 'Must be valid JSON' }),
      ]);
    case 'Table': {
      const childMeta = field.options ? childMetas[field.options] : undefined;
      if (!childMeta?.fields) return z.array(z.object({}).passthrough());
      const rowSchema = docTypeMetaToZod(childMeta, {
        // Parent superRefine validates child rows recursively in save mode to avoid duplicate issues.
        mode: 'prefill',
        childMetas,
        docperms: permCtx.docperms,
        permissionContext: { user: permCtx.user, userRoles: permCtx.userRoles },
      });
      return z.array(rowSchema);
    }
    case 'Table MultiSelect':
      return z.array(z.object({}).passthrough());
    default:
      return z.string();
  }
}

function isValidJsonOrEmpty(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    JSON.parse(raw);
    return true;
  } catch {
    return false;
  }
}
