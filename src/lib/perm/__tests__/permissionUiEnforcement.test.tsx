// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import SmartForm from '../../../views/forms/SmartForm';
import SmartList from '../../../views/lists/SmartList';
import { LinkField, __resetLinkCanCreateCache } from '../../../views/fields/LinkField';
import { registerDefaultFieldRenderers } from '../../../views/fields/FieldRenderers';
import { resolveListColumns } from '../../listColumns';
import { deriveGridColumnsFromMeta } from '../../views/frappeGridAdapter';
import { setPermissionSession } from '../evaluate';
import { createFormStore } from '../../../store/formStore';
import { createFormController } from '../../../controllers/FormController';
import { getFrappeClient } from '../../api/client';
import type { DocPerm, DocTypeMeta } from '../../../core/types';

const {
  mockGetMeta,
  mockGetDoc,
  mockSaveDoc,
  mockDeleteDoc,
  mockGetList,
  mockSearchLink,
  mockCall,
} = vi.hoisted(() => ({
  mockGetMeta: vi.fn(),
  mockGetDoc: vi.fn(),
  mockSaveDoc: vi.fn(),
  mockDeleteDoc: vi.fn(),
  mockGetList: vi.fn(),
  mockSearchLink: vi.fn(),
  mockCall: vi.fn(),
}));

vi.mock('@/lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: mockGetMeta,
    getDoc: mockGetDoc,
    saveDoc: mockSaveDoc,
    deleteDoc: mockDeleteDoc,
    getList: mockGetList,
    searchLink: mockSearchLink,
    call: mockCall,
  }),
}));

vi.mock('@/lib/frappe', () => ({
  getFrappeApp: () => ({
    call: vi.fn().mockResolvedValue({ message: [] }),
    getDocList: vi.fn().mockResolvedValue([]),
  }),
}));

vi.mock('@/lib/scripts', () => ({
  loadAndRunClientScripts: vi.fn().mockResolvedValue(undefined),
  loadAndRunListClientScripts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { name: 'engineer@example.com', full_name: 'Site Engineer', email: 'engineer@example.com', roles: ['Site Engineer'] },
    isAuthenticated: true,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

function makePerm(overrides: Partial<DocPerm>): DocPerm {
  return {
    role: 'Site Engineer',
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

const RESTRICTED_META: DocTypeMeta = {
  name: 'Project Cost',
  module: 'Projects',
  is_submittable: true,
  title_field: 'project_title',
  fields: [
    { fieldname: 'project_title', fieldtype: 'Data', label: 'Project Title', in_list_view: true, reqd: true },
    { fieldname: 'tax_id', fieldtype: 'Data', label: 'Tax ID', mask: 1, in_list_view: true },
    { fieldname: 'approved_budget', fieldtype: 'Currency', label: 'Approved Budget', permlevel: 1, in_list_view: true, reqd: true },
    { fieldname: 'secret_section', fieldtype: 'Section Break', label: 'Executive Margin' },
    { fieldname: 'internal_margin', fieldtype: 'Currency', label: 'Internal Margin', permlevel: 2, in_list_view: true, reqd: true },
  ],
};

const RESTRICTED_DOCPERMS: DocPerm[] = [
  makePerm({ role: 'Site Engineer', permlevel: 0, read: 1, write: 1, create: 0, delete: 0, submit: 0, print: 0, mask: 1 }),
  makePerm({ role: 'Site Engineer', permlevel: 1, read: 1, write: 0 }),
  makePerm({ role: 'Project Manager', permlevel: 0, read: 1, write: 1, create: 1, delete: 1, submit: 1, print: 1, mask: 0 }),
  makePerm({ role: 'Project Manager', permlevel: 1, read: 1, write: 1 }),
  makePerm({ role: 'Project Manager', permlevel: 2, read: 1, write: 1 }),
];

describe('UI permission enforcement (Issue #8)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetLinkCanCreateCache();
    registerDefaultFieldRenderers();
    setPermissionSession('engineer@example.com', ['Site Engineer']);
    mockCall.mockResolvedValue({});
  });

  afterEach(() => {
    cleanup();
    setPermissionSession(null, []);
  });

  it('SmartForm hides unreadable permlevel fields, prunes empty sections, locks read-only & masked fields, and gates toolbar actions via docinfo.permissions', async () => {
    mockGetMeta.mockResolvedValue({
      meta: RESTRICTED_META,
      childMetas: {},
      docperms: RESTRICTED_DOCPERMS,
    });
    mockGetDoc.mockResolvedValue({
      doc: {
        name: 'PC-0001',
        doctype: 'Project Cost',
        docstatus: 0,
        project_title: 'Skyline Tower A',
        tax_id: 'XXXX-9999',
        approved_budget: 500000,
      },
      docinfo: {
        attachments: [],
        comments: [],
        assignments: [],
        tags: '',
        permissions: {
          select: 1,
          read: 1,
          write: 1,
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
      },
    });

    render(
      <MemoryRouter>
        <SmartForm doctype="Project Cost" name="PC-0001" />
      </MemoryRouter>
    );

    const titleInput = await screen.findByDisplayValue('Skyline Tower A');
    expect((titleInput as HTMLInputElement).disabled).toBe(false);

    // permlevel 2 field AND its exclusive section heading are completely hidden
    expect(screen.queryByText('Internal Margin')).toBeNull();
    expect(screen.queryByText('Executive Margin')).toBeNull();

    // permlevel 1 read-only field is visible but disabled
    const budgetInput = screen.getByDisplayValue('500000') as HTMLInputElement;
    expect(budgetInput.disabled).toBe(true);

    // Frappe v16 masked field is visible but disabled
    const taxInput = screen.getByDisplayValue('XXXX-9999') as HTMLInputElement;
    expect(taxInput.disabled).toBe(true);

    // docinfo.permissions gates Submit, Print, and Delete off while allowing Update
    expect(screen.getAllByRole('button', { name: 'Update' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('SmartForm locks the entire form when docinfo.permissions.write is 0', async () => {
    mockGetMeta.mockResolvedValue({
      meta: RESTRICTED_META,
      childMetas: {},
      docperms: RESTRICTED_DOCPERMS,
    });
    mockGetDoc.mockResolvedValue({
      doc: {
        name: 'PC-0002',
        doctype: 'Project Cost',
        docstatus: 0,
        project_title: 'Read Only Tower',
      },
      docinfo: {
        permissions: {
          select: 1,
          read: 1,
          write: 0,
          create: 0,
          delete: 0,
          submit: 0,
          cancel: 0,
          amend: 0,
          print: 1,
          email: 0,
          report: 0,
          import: 0,
          export: 0,
          share: 0,
        },
      },
    });

    render(
      <MemoryRouter>
        <SmartForm doctype="Project Cost" name="PC-0002" />
      </MemoryRouter>
    );

    const titleInput = (await screen.findByDisplayValue('Read Only Tower')) as HTMLInputElement;
    expect(titleInput.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Update' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
  });

  it('FormController.validate ignores mandatory fields the user cannot read or edit by permlevel', () => {
    const store = createFormStore({
      name: 'PC-0003',
      doctype: 'Project Cost',
      docstatus: 0,
      project_title: 'Tower C',
      // Both approved_budget (permlevel 1 read-only) and internal_margin (permlevel 2 hidden) are reqd:true and empty
    });
    store.getState().setMetaBundle({}, {}, RESTRICTED_DOCPERMS);
    const controller = createFormController(store, RESTRICTED_META, false, getFrappeClient());

    expect(controller.validate()).toEqual({});
  });

  it('SmartList and ListController omit unreadable permlevel columns and hide New/Delete when user lacks create/delete', async () => {
    mockGetMeta.mockResolvedValue({
      meta: RESTRICTED_META,
      childMetas: {},
      docperms: RESTRICTED_DOCPERMS,
    });
    mockGetList.mockResolvedValue({
      rows: [
        { name: 'PC-0001', docstatus: 0, project_title: 'Skyline Tower A', tax_id: 'XXXX-9999', approved_budget: 500000 },
      ],
      keys: ['name', 'docstatus', 'project_title', 'tax_id', 'approved_budget'],
      totalCount: 1,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <SmartList doctype="Project Cost" />
      </MemoryRouter>
    );

    await screen.findByText('Skyline Tower A');

    // ListController must NOT request permlevel-2 `internal_margin` from reportview.get
    expect(mockGetList).toHaveBeenCalled();
    const requestedFields = mockGetList.mock.calls[0][0].fields as string[];
    expect(requestedFields).toContain('project_title');
    expect(requestedFields).toContain('approved_budget');
    expect(requestedFields).not.toContain('internal_margin');

    // Table headers hide unreadable permlevel 2 column
    expect(screen.queryByText('Internal Margin')).toBeNull();

    // New button is hidden because Site Engineer has create: 0
    expect(screen.queryByRole('button', { name: /New Project Cost/i })).toBeNull();

    // Row actions menu hides Delete because Site Engineer has delete: 0
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Actions for PC-0001' }));
    expect(screen.queryByText('Delete')).toBeNull();
  });

  it('resolveListColumns and deriveGridColumnsFromMeta enforce permlevel visibility and editability', () => {
    const cols = resolveListColumns(RESTRICTED_META, null, {
      docperms: RESTRICTED_DOCPERMS,
      userRoles: ['Site Engineer'],
      user: 'engineer@example.com',
    });
    expect(cols).toEqual(['project_title', 'tax_id', 'approved_budget']);

    const gridCols = deriveGridColumnsFromMeta(RESTRICTED_META, undefined, {
      docperms: RESTRICTED_DOCPERMS,
    });
    const byKey = new Map(gridCols.map((c) => [c.key, c]));
    expect(byKey.has('internal_margin')).toBe(false);
    expect(byKey.get('project_title')?.editable).toBe(true);
    expect(byKey.get('approved_budget')?.editable).toBe(false);
    expect(byKey.get('tax_id')?.editable).toBe(false);
  });

  it('LinkField forwards ignore_user_permissions to searchLink and gates create option by active user roles', async () => {
    const user = userEvent.setup();
    mockGetMeta.mockResolvedValue({
      meta: { name: 'Company', module: 'Setup', fields: [] },
      childMetas: {},
      docperms: [
        makePerm({ role: 'Site Engineer', permlevel: 0, read: 1, create: 0 }),
        makePerm({ role: 'System Manager', permlevel: 0, read: 1, create: 1 }),
      ],
    });
    mockSearchLink.mockResolvedValue([{ value: 'Vyogo Infra', description: 'Main Co' }]);

    render(
      <MemoryRouter>
        <LinkField
          field={{
            fieldname: 'company',
            fieldtype: 'Link',
            label: 'Company',
            options: 'Company',
            ignore_user_permissions: 1,
          }}
          value=""
          onChange={vi.fn()}
        />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('combobox', { name: 'Company' }));

    await waitFor(() => {
      expect(mockSearchLink).toHaveBeenCalledWith(
        expect.objectContaining({
          doctype: 'Company',
          ignoreUserPermissions: true,
        })
      );
    });

    // Site Engineer lacks create permission on Company even though System Manager has it
    expect(screen.queryByText(/Create a new Company/i)).toBeNull();
  });
});
