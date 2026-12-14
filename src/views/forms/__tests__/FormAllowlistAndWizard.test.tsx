// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import SmartForm from '../SmartForm';
import SmartList from '../../lists/SmartList';
import { registerDefaultFieldRenderers } from '../../fields/FieldRenderers';
import { FormRegistry } from '../../../core/registry/FormRegistry';
import { ListRegistry } from '../../../core/registry/ListRegistry';
import { ShellRegistry } from '../../../core/registry/ShellRegistry';
import { createExtensionHost } from '../../../core/registry/ExtensionHost';
import type { DocTypeMeta } from '../../../core/types';

const {
  mockGetMeta,
  mockGetDoc,
  mockSaveDoc,
  mockGetList,
  mockCall,
} = vi.hoisted(() => ({
  mockGetMeta: vi.fn(),
  mockGetDoc: vi.fn(),
  mockSaveDoc: vi.fn(),
  mockGetList: vi.fn(),
  mockCall: vi.fn(),
}));

vi.mock('@/lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: mockGetMeta,
    getDoc: mockGetDoc,
    saveDoc: mockSaveDoc,
    deleteDoc: vi.fn(),
    getList: mockGetList,
    searchLink: vi.fn().mockResolvedValue([]),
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
    user: { name: 'Administrator', full_name: 'Administrator', email: 'admin@example.com', roles: ['System Manager'] },
    isAuthenticated: true,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

const LARGE_PROJECT_META: DocTypeMeta = {
  name: 'Construction Project',
  module: 'Projects',
  title_field: 'project_name',
  fields: [
    { fieldname: 'tab_basics', fieldtype: 'Tab Break', label: 'Basics' },
    { fieldname: 'project_name', fieldtype: 'Data', label: 'Project Name', reqd: true, in_list_view: true },
    { fieldname: 'project_code', fieldtype: 'Data', label: 'Project Code', in_list_view: true },
    { fieldname: 'optional_notes', fieldtype: 'Data', label: 'Optional Notes', in_list_view: true },
    { fieldname: 'tab_schedule', fieldtype: 'Tab Break', label: 'Schedule' },
    { fieldname: 'start_date', fieldtype: 'Data', label: 'Start Date', reqd: true, in_list_view: true },
    { fieldname: 'buffer_days', fieldtype: 'Data', label: 'Buffer Days' },
    { fieldname: 'tab_financials', fieldtype: 'Tab Break', label: 'Financials' },
    { fieldname: 'company', fieldtype: 'Data', label: 'Company', reqd: true, in_list_view: true },
    { fieldname: 'tax_note', fieldtype: 'Data', label: 'Tax Note', mandatory_depends_on: 'eval:doc.project_code == "TAX"' },
  ],
};

describe('SmartForm visibleFields allowlist, SmartList columns allowlist, and native FormWizard (#9)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    FormRegistry.clear();
    ListRegistry.clear();
    ShellRegistry.clear();
    registerDefaultFieldRenderers();
    mockCall.mockResolvedValue({});
    mockGetMeta.mockResolvedValue({
      meta: LARGE_PROJECT_META,
      childMetas: {},
      docperms: [],
    });
    mockGetDoc.mockResolvedValue({
      doc: {
        name: 'CP-001',
        doctype: 'Construction Project',
        docstatus: 0,
        project_name: 'Skyline Heights',
        project_code: 'SKY',
        optional_notes: 'Internal memo',
        start_date: '2026-01-01',
        company: 'Vyogo Infra',
      },
      docinfo: {},
    });
    mockSaveDoc.mockResolvedValue({
      doc: { name: 'CP-NEW', doctype: 'Construction Project', docstatus: 0 },
      docinfo: {},
      messages: [],
    });
  });

  afterEach(() => {
    cleanup();
    FormRegistry.clear();
    ListRegistry.clear();
    ShellRegistry.clear();
  });

  it('SmartForm skips non-listed optional fields via host.forms.setVisibleFields while ALWAYS preserving mandatory fields (static & dynamic)', async () => {
    const user = userEvent.setup();
    const host = createExtensionHost('projectnext', { allowShell: true });
    // Only request project_code — mandatory fields (project_name, start_date, company) MUST still render!
    host.forms.setVisibleFields('Construction Project', ['project_code']);

    render(
      <MemoryRouter>
        <SmartForm doctype="Construction Project" name="CP-001" />
      </MemoryRouter>
    );

    await screen.findByDisplayValue('Skyline Heights');
    // Listed optional field renders
    expect(screen.getByDisplayValue('SKY')).toBeTruthy();
    // Non-listed optional field is skipped
    expect(screen.queryByText('Optional Notes')).toBeNull();
    // Static mandatory fields on other tabs still exist (tabs not pruned because they hold mandatory fields)
    expect(screen.getByRole('tab', { name: 'Schedule' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Financials' })).toBeTruthy();

    // Dynamic mandatory_depends_on: tax_note is skipped while project_code !== 'TAX'
    await user.click(screen.getByRole('tab', { name: 'Financials' }));
    expect(screen.queryByText('Tax Note')).toBeNull();

    // Switch back to Basics, set project_code = 'TAX' -> tax_note becomes mandatory and appears!
    await user.click(screen.getByRole('tab', { name: 'Basics' }));
    const codeInput = screen.getByDisplayValue('SKY');
    await user.clear(codeInput);
    await user.type(codeInput, 'TAX');
    await user.click(screen.getByRole('tab', { name: 'Financials' }));
    expect(await screen.findByText('Tax Note')).toBeTruthy();
  });

  it('SmartList fetches and displays only client-configured columns in declared order via host.lists.setVisibleColumns', async () => {
    const host = createExtensionHost('projectnext', { allowShell: true });
    host.lists.setVisibleColumns('Construction Project', ['company', 'project_name']);

    mockGetList.mockResolvedValue({
      rows: [
        { name: 'CP-001', docstatus: 0, company: 'Vyogo Infra', project_name: 'Skyline Heights' },
      ],
      keys: ['name', 'docstatus', 'company', 'project_name'],
      totalCount: 1,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <SmartList doctype="Construction Project" />
      </MemoryRouter>
    );

    await screen.findByText('Skyline Heights');

    // ListController requested only name/docstatus/modified + allowed columns
    const requestedFields = mockGetList.mock.calls[0][0].fields as string[];
    expect(requestedFields).toEqual(['name', 'docstatus', 'modified', 'company', 'project_name']);

    // Excluded in_list_view columns are not rendered
    expect(screen.queryByText('Optional Notes')).toBeNull();
    expect(screen.queryByText('Project Code')).toBeNull();

    // Declared order preserved: Company header appears before Project Name header
    const headers = screen.getAllByRole('columnheader').map((el) => el.textContent?.trim() ?? '');
    expect(headers.indexOf('Company')).toBeGreaterThan(-1);
    expect(headers.indexOf('Project Name')).toBeGreaterThan(headers.indexOf('Company'));
  });

  it('base-app ShellConfig.formWizard activates auto multi-step wizard on large new forms, validates each step on Next, and toggles to Full Form', async () => {
    const user = userEvent.setup();
    const host = createExtensionHost('projectnext', { allowShell: true });
    host.shell.configure({
      formWizard: {
        enabled: true,
        mode: 'new-only',
        minSteps: 3,
        allowSwitchToFullForm: true,
        validateOnNext: true,
      },
    });

    render(
      <MemoryRouter>
        <SmartForm doctype="Construction Project" name="new" />
      </MemoryRouter>
    );

    // Step 1 of 3 active (auto-generated from the 3 Tab Breaks)
    expect(await screen.findByTestId('smart-form-wizard')).toBeTruthy();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    expect(screen.getByPlaceholderText(/project name/i)).toBeTruthy();
    expect(screen.queryByPlaceholderText(/start date/i)).toBeNull();

    // Clicking Next without filling required Project Name blocks advance
    await user.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByRole('alert').textContent).toContain('Project Name is required');
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();

    // Fill Project Name and advance to Step 2
    await user.type(screen.getByPlaceholderText(/project name/i), 'Tower B');
    await user.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    expect(screen.getByPlaceholderText(/start date/i)).toBeTruthy();

    // Fill Start Date and advance to Step 3 (final step shows Create button)
    await user.type(screen.getByPlaceholderText(/start date/i), '2026-06-01');
    await user.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    expect(screen.getByPlaceholderText(/company/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create' })).toBeTruthy();

    // User can toggle to Full Form and back to Guided Wizard
    await user.click(screen.getByRole('button', { name: /Switch to Full Form/i }));
    expect(screen.queryByTestId('smart-form-wizard')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Guided Wizard/i }));
    expect(screen.getByTestId('smart-form-wizard')).toBeTruthy();

    // Advance back to Step 3 after switching views, fill Company, and Create
    if (screen.queryByText('Step 1 of 3')) {
      await user.click(screen.getByRole('button', { name: /Next/i }));
      await user.click(screen.getByRole('button', { name: /Next/i }));
    }
    await user.type(screen.getByPlaceholderText(/company/i), 'Vyogo Infra');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(mockSaveDoc).toHaveBeenCalledTimes(1);
    });
  });

  it('explicit custom wizard steps surface any unassigned mandatory fields safely in the last step', async () => {
    const user = userEvent.setup();
    const host = createExtensionHost('projectnext', { allowShell: true });
    host.forms.configureWizard('Construction Project', {
      mode: 'always',
      steps: [
        { id: 'step-identity', title: 'Project Identity', fields: ['project_name', 'project_code'] },
        { id: 'step-dates', title: 'Timeline', fields: ['start_date'] },
        // Note: `company` is mandatory (reqd: true) and intentionally omitted from steps!
      ],
    });

    render(
      <MemoryRouter>
        <SmartForm doctype="Construction Project" name="new" />
      </MemoryRouter>
    );

    expect(await screen.findByText('Step 1 of 2')).toBeTruthy();
    await user.type(screen.getByPlaceholderText(/project name/i), 'Tower C');
    await user.click(screen.getByRole('button', { name: /Next/i }));

    // Step 2 includes both Timeline (start_date) and the safety-net Required Details (company)
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
    expect(screen.getByPlaceholderText(/start date/i)).toBeTruthy();
    expect(screen.getByText('Required Details')).toBeTruthy();
    expect(screen.getByPlaceholderText(/company/i)).toBeTruthy();
  });
});
