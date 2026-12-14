import type { DocInfo, DocPerm, DocTypeMeta, Document } from '../../../core/types';
import {
  getPermissionSession,
  resolveDocumentPermissions,
  resolveFieldPermission,
} from '../../../lib/perm/evaluate';

export interface RoleOption {
  name: string;
  desk_access?: 0 | 1;
}

/** Derives up to 2 uppercase initials from a display name or email. */
export function getUserInitials(name: string): string {
  const cleaned = name.split('@')[0].replace(/[._-]+/g, ' ').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Resolves display name from Frappe User doc fields. */
export function getUserDisplayName(doc: Document): string {
  const full = typeof doc.full_name === 'string' ? doc.full_name.trim() : '';
  const combined = [doc.first_name, doc.middle_name, doc.last_name]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim())
    .join(' ');
  return combined || full || (typeof doc.email === 'string' && doc.email) || doc.name || 'New User';
}

/** Extracts the set of assigned role names from Frappe's `User.roles` (`Has Role`) table. */
export function extractAssignedRoles(doc: Document): Set<string> {
  const roles = new Set<string>();
  const raw = doc.roles;
  if (!Array.isArray(raw)) return roles;
  for (const row of raw) {
    if (row && typeof row === 'object') {
      const role = (row as { role?: unknown }).role;
      if (typeof role === 'string' && role.trim()) {
        roles.add(role.trim());
      }
    }
  }
  return roles;
}

/** Returns an updated `Has Role` child table with `roleName` added or removed. */
export function toggleUserRoleRow(
  doc: Document,
  roleName: string,
  checked: boolean
): Record<string, unknown>[] {
  const existing = Array.isArray(doc.roles)
    ? (doc.roles.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object')))
    : [];

  if (!checked) {
    return existing
      .filter((row) => row.role !== roleName)
      .map((row, idx) => ({ ...row, idx: idx + 1 }));
  }

  if (existing.some((row) => row.role === roleName)) {
    return existing;
  }

  return [
    ...existing,
    {
      __islocal: 1,
      doctype: 'Has Role',
      parent: doc.name || '',
      parenttype: 'User',
      parentfield: 'roles',
      role: roleName,
      idx: existing.length + 1,
    },
  ];
}

/** Parses newline-delimited Select options from `DocTypeMeta` for a given fieldname. */
export function getMetaSelectOptions(
  meta: DocTypeMeta | null,
  fieldname: string,
  fallback: readonly string[] = []
): string[] {
  const df = meta?.fields.find((f) => f.fieldname === fieldname);
  if (typeof df?.options === 'string' && df.options.trim()) {
    const parsed = df.options
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length > 0) return parsed;
  }
  return [...fallback];
}

/**
 * Determines whether the current user can edit admin-level `User` fields (`enabled`, `roles`,
 * `role_profile_name`, `module_profile`, API keys) using Frappe's `permlevel 1` & `docinfo` rules.
 */
export function resolveUserProfilePermissions(options: {
  isNew: boolean;
  readOnly: boolean;
  docinfo: DocInfo | null;
  docperms: readonly DocPerm[];
}): { canSave: boolean; canEditAdmin: boolean; canDelete: boolean } {
  const { isNew, readOnly, docinfo, docperms } = options;
  const session = getPermissionSession();

  const docActions = resolveDocumentPermissions({
    isNew,
    readOnly,
    docstatus: 0,
    isSubmittable: false,
    docinfo,
    docperms,
    ...session,
  });

  const adminFieldPerm = resolveFieldPermission(
    { permlevel: 1 },
    { docperms, ...session }
  );

  const canSave = docActions.canWrite;
  const canEditAdmin = canSave && adminFieldPerm.editable;
  return { canSave, canEditAdmin, canDelete: docActions.canDelete };
}
