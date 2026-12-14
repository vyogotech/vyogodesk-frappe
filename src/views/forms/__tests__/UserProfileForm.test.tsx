// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { UserProfileForm } from '../user/UserProfileForm';
import { registerDefaultFieldRenderers } from '../../fields/FieldRenderers';
import { setPermissionSession } from '../../../lib/perm/evaluate';
import type { DocPerm, DocTypeMeta } from '../../../core/types';

const {
  mockGetMeta,
  mockGetDoc,
  mockSaveDoc,
  mockGetList,
  mockCall,
  mockUploadFile,
} = vi.hoisted(() => ({
  mockGetMeta: vi.fn(),
  mockGetDoc: vi.fn(),
  mockSaveDoc: vi.fn(),
  mockGetList: vi.fn(),
  mockCall: vi.fn(),
  mockUploadFile: vi.fn(),
}));

vi.mock('@/lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: mockGetMeta,
    getDoc: mockGetDoc,
    saveDoc: mockSaveDoc,
    deleteDoc: vi.fn(),
    getList: mockGetList,
    searchLink: vi.fn().mockResolvedValue([]),
    uploadFile: mockUploadFile,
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
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { name: 'Administrator', full_name: 'Administrator', email: 'admin@vyogo.tech', roles: ['System Manager'] },
    isAuthenticated: true,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

function makePerm(overrides: Partial<DocPerm>): DocPerm {
  return {
    role: 'System Manager',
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

const USER_META: DocTypeMeta = {
  name: 'User',
  module: 'Core',
  title_field: 'full_name',
  fields: [
    { fieldname: 'email', fieldtype: 'Data', label: 'Email', reqd: true },
    { fieldname: 'first_name', fieldtype: 'Data', label: 'First Name', reqd: true },
    { fieldname: 'last_name', fieldtype: 'Data', label: 'Last Name' },
    { fieldname: 'username', fieldtype: 'Data', label: 'Username' },
    { fieldname: 'enabled', fieldtype: 'Check', label: 'Enabled', permlevel: 1 },
    { fieldname: 'time_zone', fieldtype: 'Select', label: 'Time Zone', options: 'Asia/Kolkata\nUTC' },
    { fieldname: 'desk_theme', fieldtype: 'Select', label: 'Desk Theme', options: 'Automatic\nLight\nDark' },
  ],
};

const USER_DOCPERMS: DocPerm[] = [
  makePerm({ role: 'System Manager', permlevel: 0, read: 1, write: 1, create: 1, delete: 1 }),
  makePerm({ role: 'System Manager', permlevel: 1, read: 1, write: 1 }),
  makePerm({ role: 'Desk User', permlevel: 0, read: 1, write: 1, create: 0, delete: 0 }),
  makePerm({ role: 'Desk User', permlevel: 1, read: 1, write: 0 }),
];

describe('UserProfileForm (built-in User DocType renderer)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerDefaultFieldRenderers();
    setPermissionSession('Administrator', ['System Manager']);
    mockGetMeta.mockResolvedValue({
      meta: USER_META,
      childMetas: {},
      docperms: USER_DOCPERMS,
    });
    mockGetList.mockResolvedValue({
      rows: [
        { name: 'Projects Manager', desk_access: 1 },
        { name: 'Site Engineer', desk_access: 1 },
        { name: 'Stock Manager', desk_access: 1 },
      ],
      keys: ['name', 'desk_access'],
      totalCount: 3,
      hasMore: false,
    });
    mockGetDoc.mockResolvedValue({
      doc: {
        name: 'priya.nair@vyogo.tech',
        doctype: 'User',
        docstatus: 0,
        email: 'priya.nair@vyogo.tech',
        first_name: 'Priya',
        last_name: 'Nair',
        full_name: 'Priya Nair',
        username: 'priyanair',
        enabled: 1,
        user_type: 'System User',
        time_zone: 'Asia/Kolkata',
        desk_theme: 'Automatic',
        api_key: 'f8a21c9d04e7b11',
        roles: [{ doctype: 'Has Role', role: 'Projects Manager', idx: 1 }],
      },
      docinfo: {
        permissions: {
          select: 1,
          read: 1,
          write: 1,
          create: 1,
          delete: 1,
          submit: 0,
          cancel: 0,
          amend: 0,
          print: 1,
          email: 1,
          report: 1,
          import: 0,
          export: 1,
          share: 1,
        },
      },
    });
    mockSaveDoc.mockResolvedValue({
      doc: { name: 'priya.nair@vyogo.tech', doctype: 'User', docstatus: 0, first_name: 'Priya', last_name: 'Menon' },
      docinfo: {},
      messages: [],
    });
    mockCall.mockResolvedValue({ api_secret: 'sec_9911aa22bb' });
  });

  afterEach(() => {
    cleanup();
    setPermissionSession(null, []);
  });

  it('renders Hero Profile Card, edits profile fields, toggles roles in searchable matrix, and saves', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <UserProfileForm doctype="User" name="priya.nair@vyogo.tech" />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Priya Nair' })).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('1 role')).toBeTruthy();

    // Edit last name
    const lastNameInput = screen.getByLabelText('Last Name');
    await user.clear(lastNameInput);
    await user.type(lastNameInput, 'Menon');
    expect(screen.getByText('Unsaved')).toBeTruthy();

    // Switch to Roles & Access, filter and toggle Stock Manager
    await user.click(screen.getByRole('button', { name: /Roles & Access/i }));
    const search = screen.getByLabelText('Filter roles');
    await user.type(search, 'Stock');
    const stockCheckbox = screen.getByRole('checkbox', { name: 'Stock Manager' });
    await user.click(stockCheckbox);
    expect(screen.getByText('2 roles')).toBeTruthy();

    // Save changes
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => {
      expect(mockSaveDoc).toHaveBeenCalledTimes(1);
    });
    const savedPayload = mockSaveDoc.mock.calls[0][0];
    expect(savedPayload.last_name).toBe('Menon');
    expect(savedPayload.roles.map((r: { role: string }) => r.role)).toContain('Stock Manager');
  });

  it('locks admin controls for self-service users lacking permlevel 1 write access', async () => {
    const user = userEvent.setup();
    setPermissionSession('priya.nair@vyogo.tech', ['Desk User']);

    render(
      <MemoryRouter>
        <UserProfileForm doctype="User" name="priya.nair@vyogo.tech" />
      </MemoryRouter>
    );

    await screen.findByRole('heading', { name: 'Priya Nair' });
    expect(screen.getByText(/Self-service mode/i)).toBeTruthy();

    // Enabled switch is disabled and Reset Password button is hidden
    const enabledSwitch = screen.getByRole('switch', { name: 'Enabled' }) as HTMLButtonElement;
    expect(enabledSwitch.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Reset Password/i })).toBeNull();

    // Roles checkboxes are disabled
    await user.click(screen.getByRole('button', { name: /Roles & Access/i }));
    const roleCheckbox = screen.getByRole('checkbox', { name: 'Projects Manager' }) as HTMLButtonElement;
    expect(roleCheckbox.disabled).toBe(true);

    // Generate Keys button is disabled in Security & API
    await user.click(screen.getByRole('button', { name: /Security & API/i }));
    const genBtn = screen.getByRole('button', { name: /Generate Keys/i }) as HTMLButtonElement;
    expect(genBtn.disabled).toBe(true);
  });

  it('calls generate_keys and reset_password RPCs cleanly for administrators', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <UserProfileForm doctype="User" name="priya.nair@vyogo.tech" />
      </MemoryRouter>
    );

    await screen.findByRole('heading', { name: 'Priya Nair' });

    await user.click(screen.getByRole('button', { name: /Reset Password/i }));
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.core.doctype.user.user.reset_password', {
        user: 'priya.nair@vyogo.tech',
      });
    });

    await user.click(screen.getByRole('button', { name: /Security & API/i }));
    await user.click(screen.getByRole('button', { name: /Generate Keys/i }));
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.core.doctype.user.user.generate_keys', {
        user: 'priya.nair@vyogo.tech',
      });
    });
    expect(await screen.findByDisplayValue('sec_9911aa22bb')).toBeTruthy();
  });

  it('supports toggling to Standard Form and back to Profile View', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <UserProfileForm doctype="User" name="priya.nair@vyogo.tech" />
      </MemoryRouter>
    );

    await screen.findByRole('heading', { name: 'Priya Nair' });
    await user.click(screen.getByRole('button', { name: /Standard Form/i }));

    expect(await screen.findByRole('button', { name: /Profile View/i })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Profile View/i }));
    expect(await screen.findByRole('heading', { name: 'Priya Nair' })).toBeTruthy();
  });
});
