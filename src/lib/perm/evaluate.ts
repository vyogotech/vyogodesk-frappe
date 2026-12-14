// Pure permission evaluator (1B, closes A4 — "no permission model, docperms discarded, permlevel
// not even in the types"). Two DIFFERENT permission questions, don't conflate them:
//
//  1. "Can this user do X (read/write/submit/...) on THIS document at all?" — already answered by
//     `docinfo.permissions` (ResolvedDocPermissions) from `getDoc`. Don't recompute that here.
//  2. "Given the user has base document access, can they see/edit a field gated behind a higher
//     permlevel?" — Frappe's field-level permlevel gating, which docinfo.permissions does NOT
//     express (it's a single resolved object, not broken down per permlevel). THIS is what this
//     module computes, from the DocType's configured DocPerm rows + the user's roles.

import type { DocField, DocInfo, DocPerm, DocTypeMeta } from '../../core/types';

export interface PermlevelAccess {
  read: boolean;
  write: boolean;
}

export interface PermissionContext {
  docperms: readonly DocPerm[];
  userRoles: readonly string[];
  user?: string | null;
}

export interface ResolvedFieldPermission {
  visible: boolean;
  editable: boolean;
  masked: boolean;
}

export interface DocumentActionPermissions {
  canCreate: boolean;
  canWrite: boolean;
  canSubmit: boolean;
  canCancel: boolean;
  canAmend: boolean;
  canDelete: boolean;
  canPrint: boolean;
}

export interface ListActionPermissions {
  canCreate: boolean;
  canDelete: boolean;
}

interface PermissionSession {
  user: string | null;
  roles: string[];
}

let permissionSession: PermissionSession = { user: null, roles: [] };

/**
 * Syncs the authenticated user and role list from AuthContext / Desk boot so both React views
 * and headless controllers (FormController, ListController) evaluate the same role set.
 */
export function setPermissionSession(
  user: string | null,
  roles?: readonly string[]
): void {
  permissionSession = {
    user,
    roles: Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string' && r.length > 0) : [],
  };
}

/** Reads the active permission session, falling back to `window.frappe.boot.user` if hydrated. */
export function getPermissionSession(): { user: string | null; userRoles: readonly string[] } {
  let user = permissionSession.user;
  let roles: readonly string[] = permissionSession.roles;

  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      frappe?: {
        session?: { user?: string };
        boot?: { user?: { name?: string; roles?: unknown } };
      };
    };
    const bootRoles = win.frappe?.boot?.user?.roles;
    if (roles.length === 0 && Array.isArray(bootRoles) && bootRoles.length > 0) {
      roles = bootRoles.filter((r): r is string => typeof r === 'string' && r.length > 0);
      if (!user) {
        user = win.frappe?.boot?.user?.name ?? win.frappe?.session?.user ?? null;
      }
    }
  }

  return { user, userRoles: roles };
}

function isAdministrator(user?: string | null): boolean {
  return user === 'Administrator';
}

function hasEvaluatableRoleContext(ctx: PermissionContext): boolean {
  return !isAdministrator(ctx.user) && ctx.docperms.length > 0 && ctx.userRoles.length > 0;
}

/**
 * Whether any of `userRoles` has a DocPerm row for `permlevel` granting read/write. Permlevel 0
 * is governed by the document-level resolved permissions instead (see module doc) — this is for
 * permlevel >= 1 field gating specifically, though it's safe to call for any level.
 */
export function evaluatePermlevelAccess(
  docperms: readonly DocPerm[],
  userRoles: readonly string[],
  permlevel: number
): PermlevelAccess {
  const roleSet = new Set(userRoles);
  const applicable = docperms.filter((p) => (p.permlevel ?? 0) === permlevel && roleSet.has(p.role));

  return {
    read: applicable.some((p) => p.read === 1),
    write: applicable.some((p) => p.write === 1),
  };
}

/**
 * A field is effectively read-only if its permlevel's rows grant read but not write for every
 * role the user holds that has read at that level — i.e. write access requires at least one
 * matching role with write:1, not just any role with read:1.
 */
export function isFieldEditable(
  docperms: readonly DocPerm[],
  userRoles: readonly string[],
  fieldPermlevel: number | undefined
): boolean {
  const level = fieldPermlevel ?? 0;
  if (level === 0) return true; // base level — governed by docinfo.permissions, not this module
  return evaluatePermlevelAccess(docperms, userRoles, level).write;
}

export function isFieldVisible(
  docperms: readonly DocPerm[],
  userRoles: readonly string[],
  fieldPermlevel: number | undefined
): boolean {
  const level = fieldPermlevel ?? 0;
  if (level === 0) return true;
  return evaluatePermlevelAccess(docperms, userRoles, level).read;
}

/**
 * Frappe v16 field masking: when a DocField has `mask: 1` and every matching readable DocPerm
 * row for the user's roles at that permlevel also has `mask: 1`, the server returns masked
 * placeholder text — the UI must keep the field read-only so saving never overwrites real data.
 */
export function isFieldMasked(
  docperms: readonly DocPerm[],
  userRoles: readonly string[],
  field: Pick<DocField, 'permlevel' | 'mask'>,
  user?: string | null
): boolean {
  if (!field.mask || isAdministrator(user) || docperms.length === 0 || userRoles.length === 0) {
    return false;
  }
  const level = field.permlevel ?? 0;
  const roleSet = new Set(userRoles);
  const readable = docperms.filter(
    (p) => (p.permlevel ?? 0) === level && roleSet.has(p.role) && p.read === 1
  );
  return readable.length > 0 && readable.every((p) => p.mask === 1);
}

/**
 * Resolves field visibility, editability, and masking for UI views (`FieldDispatcher`,
 * `SmartForm`, `TableField`, `SmartList`, `FormController`). Fails open only when no role/perm
 * metadata is loaded (e.g. unbooted isolated tests or child DocTypes without parent docperms).
 */
export function resolveFieldPermission(
  field: Pick<DocField, 'permlevel' | 'mask'>,
  ctx: PermissionContext
): ResolvedFieldPermission {
  if (!hasEvaluatableRoleContext(ctx)) {
    return { visible: true, editable: true, masked: false };
  }

  const level = field.permlevel ?? 0;
  const visible = isFieldVisible(ctx.docperms, ctx.userRoles, level);
  const masked = visible && isFieldMasked(ctx.docperms, ctx.userRoles, field, ctx.user);
  const editable = visible && !masked && isFieldEditable(ctx.docperms, ctx.userRoles, level);
  return { visible, editable, masked };
}

function hasLevel0Right(
  ctx: PermissionContext,
  right: 'create' | 'write' | 'submit' | 'cancel' | 'amend' | 'delete' | 'print'
): boolean {
  if (!hasEvaluatableRoleContext(ctx)) return true;
  const roleSet = new Set(ctx.userRoles);
  return ctx.docperms.some((p) => (p.permlevel ?? 0) === 0 && roleSet.has(p.role) && p[right] === 1);
}

/**
 * Resolves toolbar and editability permissions for `SmartForm`:
 * - Existing docs with `docinfo.permissions` trust the server's exact per-doc resolution.
 * - New docs (or docs without `docinfo.permissions`) fall back to level-0 `docperms`.
 */
export function resolveDocumentPermissions(options: {
  isNew: boolean;
  readOnly: boolean;
  docstatus: number;
  isSubmittable: boolean;
  docinfo?: DocInfo | null;
  docperms: readonly DocPerm[];
  userRoles: readonly string[];
  user?: string | null;
}): DocumentActionPermissions {
  const { isNew, readOnly, docstatus, isSubmittable, docinfo, docperms, userRoles, user } = options;
  const ctx: PermissionContext = { docperms, userRoles, user };
  const resolved = !isNew ? docinfo?.permissions : undefined;

  const canCreate = !readOnly && hasLevel0Right(ctx, 'create');
  const baseWrite = resolved ? resolved.write === 1 : isNew ? canCreate : hasLevel0Right(ctx, 'write');
  const baseSubmit = resolved ? resolved.submit === 1 : hasLevel0Right(ctx, 'submit');
  const baseCancel = resolved ? resolved.cancel === 1 : hasLevel0Right(ctx, 'cancel');
  const baseAmend = resolved ? resolved.amend === 1 : hasLevel0Right(ctx, 'amend');
  const baseDelete = resolved ? resolved.delete === 1 : hasLevel0Right(ctx, 'delete');
  const basePrint = resolved ? resolved.print === 1 : hasLevel0Right(ctx, 'print');

  const canAmend = !readOnly && isSubmittable && docstatus === 2 && baseAmend;
  const canCancel = !readOnly && isSubmittable && docstatus === 1 && baseCancel;
  const canSubmit = !readOnly && isSubmittable && docstatus === 0 && !isNew && baseSubmit;
  const canWrite = !readOnly && docstatus === 0 && baseWrite;
  const canDelete = !readOnly && !isNew && !canAmend && baseDelete;
  const canPrint = !isNew && basePrint;

  return { canCreate, canWrite, canSubmit, canCancel, canAmend, canDelete, canPrint };
}

/** Resolves Create and Delete availability for `SmartList` and `LinkField`. */
export function resolveListPermissions(options: {
  readOnly?: boolean;
  meta?: Pick<DocTypeMeta, 'issingle' | 'in_create'> | null;
  docperms: readonly DocPerm[];
  userRoles: readonly string[];
  user?: string | null;
}): ListActionPermissions {
  const { readOnly = false, meta, docperms, userRoles, user } = options;
  const ctx: PermissionContext = { docperms, userRoles, user };
  const canCreate =
    !readOnly && !meta?.issingle && !meta?.in_create && hasLevel0Right(ctx, 'create');
  const canDelete = !readOnly && hasLevel0Right(ctx, 'delete');
  return { canCreate, canDelete };
}
