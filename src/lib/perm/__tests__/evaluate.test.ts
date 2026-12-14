import { describe, it, expect, afterEach } from 'vitest';
import {
  evaluatePermlevelAccess,
  getPermissionSession,
  isFieldEditable,
  isFieldMasked,
  isFieldVisible,
  resolveDocumentPermissions,
  resolveFieldPermission,
  resolveListPermissions,
  setPermissionSession,
} from '../evaluate';
import type { DocPerm, DocInfo } from '../../../core/types';

function perm(overrides: Partial<DocPerm>): DocPerm {
  return {
    role: 'Sales User',
    permlevel: 0,
    read: 0,
    write: 0,
    create: 0,
    delete: 0,
    submit: 0,
    cancel: 0,
    amend: 0,
    report: 0,
    export: 0,
    import: 0,
    share: 0,
    print: 0,
    email: 0,
    if_owner: 0,
    select: 0,
    ...overrides,
  };
}

describe('evaluatePermlevelAccess', () => {
  const docperms: DocPerm[] = [
    perm({ role: 'Sales User', permlevel: 1, read: 1, write: 0 }),
    perm({ role: 'Sales Manager', permlevel: 1, read: 1, write: 1 }),
    perm({ role: 'Accounts User', permlevel: 2, read: 1, write: 1 }),
  ];

  it('grants read but not write to a role with read-only access at that permlevel', () => {
    const access = evaluatePermlevelAccess(docperms, ['Sales User'], 1);
    expect(access).toEqual({ read: true, write: false });
  });

  it('grants write when the role has write:1 at that permlevel', () => {
    const access = evaluatePermlevelAccess(docperms, ['Sales Manager'], 1);
    expect(access).toEqual({ read: true, write: true });
  });

  it('grants write if ANY held role grants it, even if others do not', () => {
    const access = evaluatePermlevelAccess(docperms, ['Sales User', 'Sales Manager'], 1);
    expect(access).toEqual({ read: true, write: true });
  });

  it('denies both when the user holds no role with a row at that permlevel', () => {
    const access = evaluatePermlevelAccess(docperms, ['Accounts User'], 1);
    expect(access).toEqual({ read: false, write: false });
  });
});

describe('isFieldEditable / isFieldVisible', () => {
  const docperms: DocPerm[] = [perm({ role: 'Accounts User', permlevel: 1, read: 1, write: 0 })];

  it('permlevel 0 (or undefined) is always visible/editable here — governed by docinfo.permissions instead', () => {
    expect(isFieldVisible(docperms, [], 0)).toBe(true);
    expect(isFieldEditable(docperms, [], undefined)).toBe(true);
  });

  it('a field at permlevel 1 is visible but not editable for a read-only role', () => {
    expect(isFieldVisible(docperms, ['Accounts User'], 1)).toBe(true);
    expect(isFieldEditable(docperms, ['Accounts User'], 1)).toBe(false);
  });

  it('a field at permlevel 1 is neither visible nor editable for a role with no row there', () => {
    expect(isFieldVisible(docperms, ['Sales User'], 1)).toBe(false);
    expect(isFieldEditable(docperms, ['Sales User'], 1)).toBe(false);
  });
});

describe('isFieldMasked & resolveFieldPermission', () => {
  afterEach(() => {
    setPermissionSession(null, []);
  });

  const docperms: DocPerm[] = [
    perm({ role: 'Support User', permlevel: 0, read: 1, write: 1, mask: 1 }),
    perm({ role: 'Support Manager', permlevel: 0, read: 1, write: 1, mask: 0 }),
    perm({ role: 'Support User', permlevel: 1, read: 1, write: 0 }),
    perm({ role: 'Support Manager', permlevel: 1, read: 1, write: 1 }),
  ];

  it('marks field masked and non-editable when all readable roles for that level have mask:1', () => {
    expect(isFieldMasked(docperms, ['Support User'], { permlevel: 0, mask: 1 })).toBe(true);
    expect(
      resolveFieldPermission(
        { permlevel: 0, mask: 1 },
        { docperms, userRoles: ['Support User'], user: 'agent@example.com' }
      )
    ).toEqual({ visible: true, editable: false, masked: true });
  });

  it('unmasks when the user also holds a role without mask:1 or is Administrator', () => {
    expect(isFieldMasked(docperms, ['Support User', 'Support Manager'], { permlevel: 0, mask: 1 })).toBe(false);
    expect(isFieldMasked(docperms, ['Support User'], { permlevel: 0, mask: 1 }, 'Administrator')).toBe(false);
  });

  it('bypasses permlevel restrictions for Administrator', () => {
    expect(
      resolveFieldPermission(
        { permlevel: 2, mask: 1 },
        { docperms, userRoles: ['Support User'], user: 'Administrator' }
      )
    ).toEqual({ visible: true, editable: true, masked: false });
  });

  it('stores and retrieves session identity cleanly', () => {
    setPermissionSession('site.eng@example.com', ['Site Engineer', 'All']);
    expect(getPermissionSession()).toEqual({
      user: 'site.eng@example.com',
      userRoles: ['Site Engineer', 'All'],
    });
  });
});

describe('resolveDocumentPermissions & resolveListPermissions', () => {
  const docperms: DocPerm[] = [
    perm({ role: 'Viewer', permlevel: 0, read: 1, write: 0, create: 0, delete: 0, print: 0 }),
    perm({ role: 'Editor', permlevel: 0, read: 1, write: 1, create: 1, delete: 1, submit: 1, cancel: 1, amend: 1, print: 1 }),
  ];

  it('gates SmartForm actions strictly by docinfo.permissions for existing documents', () => {
    const readOnlyDocInfo: DocInfo = {
      permissions: {
        select: 1,
        read: 1,
        write: 0,
        create: 0,
        delete: 0,
        submit: 0,
        cancel: 0,
        amend: 0,
        print: 0,
        email: 0,
        report: 0,
        import: 0,
        export: 0,
        share: 0,
      },
    };
    const actions = resolveDocumentPermissions({
      isNew: false,
      readOnly: false,
      docstatus: 0,
      isSubmittable: true,
      docinfo: readOnlyDocInfo,
      docperms,
      userRoles: ['Editor'],
      user: 'user@example.com',
    });
    expect(actions).toEqual({
      canCreate: true,
      canWrite: false,
      canSubmit: false,
      canCancel: false,
      canAmend: false,
      canDelete: false,
      canPrint: false,
    });
  });

  it('gates SmartList create and delete actions by level-0 docperms', () => {
    expect(
      resolveListPermissions({
        meta: { issingle: false, in_create: false },
        docperms,
        userRoles: ['Viewer'],
        user: 'viewer@example.com',
      })
    ).toEqual({ canCreate: false, canDelete: false });

    expect(
      resolveListPermissions({
        meta: { issingle: false, in_create: false },
        docperms,
        userRoles: ['Editor'],
        user: 'editor@example.com',
      })
    ).toEqual({ canCreate: true, canDelete: true });
  });
});
