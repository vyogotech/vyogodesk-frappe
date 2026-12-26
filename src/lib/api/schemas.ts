import { z } from 'zod';
import { FrappeApiError } from './errors';

// Permissive runtime validation schemas for FrappeClient RPC envelopes.
// Every object uses `.passthrough()` so custom fields and version-specific keys survive untouched.

export const frappeRecordSchema = z.object({}).passthrough();

export const frappeDocumentSchema = z
  .object({
    name: z.union([z.string(), z.number()]).optional(),
    doctype: z.string().optional(),
  })
  .passthrough();

export const frappeDocInfoSchema = z.object({}).passthrough();

export const frappeDocPermSchema = z.object({}).passthrough();

export const frappeMetaEntrySchema = z
  .object({
    name: z.string().min(1),
    fields: z.array(z.object({}).passthrough()).optional(),
    permissions: z.array(frappeDocPermSchema).optional(),
  })
  .passthrough();

export const getDocEnvelopeSchema = z
  .object({
    docs: z.array(frappeDocumentSchema).optional(),
    docinfo: frappeDocInfoSchema.nullable().optional(),
    message: z.unknown().optional(),
  })
  .passthrough();

export const saveDocsEnvelopeSchema = z
  .object({
    docs: z
      .array(
        frappeDocumentSchema.extend({
          localname: z.string().optional(),
        })
      )
      .optional(),
    docinfo: frappeDocInfoSchema.nullable().optional(),
    _server_messages: z.string().nullable().optional(),
  })
  .passthrough();

export const getMetaEnvelopeSchema = z
  .object({
    docs: z.array(frappeMetaEntrySchema).optional(),
    user_settings: z.union([z.string(), z.record(z.string(), z.unknown()), z.null()]).optional(),
  })
  .passthrough();

export const reportViewResultSchema = z.union([
  z.array(z.unknown()),
  z
    .object({
      keys: z.array(z.string()).optional(),
      values: z.array(z.array(z.unknown())).optional(),
    })
    .passthrough(),
  z.undefined(),
  z.null(),
]);

export const getCountResultSchema = z
  .union([
    z.number().finite(),
    z.string().regex(/^\d+$/).transform((v) => Number(v)),
    z.null(),
    z.undefined(),
  ]);

export const linkOptionSchema = z
  .object({
    value: z.union([z.string(), z.number()]).transform((v) => String(v)),
    label: z.union([z.string(), z.null()]).optional(),
    description: z.union([z.string(), z.null()]).optional(),
  })
  .passthrough();

export const searchLinkEnvelopeSchema = z
  .object({
    message: z.array(linkOptionSchema).optional(),
    results: z.array(linkOptionSchema).optional(),
  })
  .passthrough();

export const uploadFileEnvelopeSchema = z
  .object({
    message: z
      .object({
        file_url: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough();

const userSettingsObjectSchema = z.record(z.string(), z.unknown());

/** Validate an RPC payload against a Zod schema, throwing a descriptive FrappeApiError on mismatch. */
export function parseRpcPayload<TOutput, TDef extends z.ZodTypeDef = z.ZodTypeDef, TInput = unknown>(
  schema: z.ZodType<TOutput, TDef, TInput>,
  data: unknown,
  endpoint: string
): TOutput {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issueSummary = result.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new FrappeApiError(`Invalid response shape from ${endpoint}: ${issueSummary}`, {
      httpStatus: 502,
      excType: 'ResponseValidationError',
    });
  }
  return result.data;
}

/** Parse JSON safely and validate against a schema; returns undefined on malformed input. */
export function parseJsonWithSchema<T>(
  raw: string,
  schema: z.ZodType<T>
): T | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = schema.safeParse(parsed);
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}

/** Parse Frappe `getdoctype`'s `user_settings` (JSON string or object); ignores malformed payloads. */
export function parseUserSettings(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw === 'string' && raw.trim()) {
    return parseJsonWithSchema(raw, userSettingsObjectSchema);
  }
  const result = userSettingsObjectSchema.safeParse(raw);
  return result.success ? result.data : undefined;
}
