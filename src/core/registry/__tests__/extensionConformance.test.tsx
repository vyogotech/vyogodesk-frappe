// @vitest-environment jsdom
import React, { useMemo } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useRoutes, type RouteObject } from 'react-router-dom';
import { defineExtension } from '../../../sdk';
import { installExtension } from '../installExtension';
import { DocTypeRegistry } from '../DocTypeRegistry';
import { FieldRegistry } from '../FieldRegistry';
import { NavRegistry } from '../NavRegistry';
import { RouteRegistry } from '../RouteRegistry';
import { FormRegistry } from '../FormRegistry';
import { ListRegistry } from '../ListRegistry';
import { CommandRegistry } from '../CommandRegistry';
import { WidgetRegistry } from '../WidgetRegistry';
import { ScriptRegistry } from '../ScriptRegistry';
import { ExtensionErrorBoundary } from '../ExtensionErrorBoundary';
import { registerDefaultFieldRenderers } from '../../../views/fields/FieldRenderers';
import { SmartForm } from '../../../views/forms';
import { SmartList } from '../../../views/lists';
import { PrintPreview } from '../../../components/print/PrintPreview';
import { CommandPalette } from '../../../components/CommandPalette';
import { CommandProvider, useCommand } from '../../../contexts/CommandContext';
import { WorkspaceDashboard } from '../../../components/WorkspaceDashboard';
import { SidebarProvider } from '../../../components/ui/sidebar';
import { NavPanel } from '../../../components/nav/NavPanel';
import { useExtensionRoutes } from '../../../hooks/useRegistry';
import { routes as coreRoutes } from '../../../routes';
import type { DocTypeMeta, Document, FieldRendererProps } from '../../types';
import type { Workspace, WorkspaceWidget } from '../../../hooks/useWorkspaces';

if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn();
}

const {
  mockGetMeta,
  mockGetDoc,
  mockSaveDoc,
  mockDeleteDoc,
  mockGetList,
  mockGetCount,
  mockClientCall,
  mockAppCall,
  mockGetDocList,
  mockUseCurrentWorkspace,
  mockUseWorkspaces,
} = vi.hoisted(() => ({
  mockGetMeta: vi.fn(),
  mockGetDoc: vi.fn(),
  mockSaveDoc: vi.fn(),
  mockDeleteDoc: vi.fn(),
  mockGetList: vi.fn(),
  mockGetCount: vi.fn(),
  mockClientCall: vi.fn(),
  mockAppCall: vi.fn(),
  mockGetDocList: vi.fn(),
  mockUseCurrentWorkspace: vi.fn(),
  mockUseWorkspaces: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: mockGetMeta,
    getDoc: mockGetDoc,
    saveDoc: mockSaveDoc,
    deleteDoc: mockDeleteDoc,
    getList: mockGetList,
    getCount: mockGetCount,
    call: mockClientCall,
  }),
}));

vi.mock('../../../lib/frappe', () => ({
  getFrappeApp: () => ({
    call: mockAppCall,
    getDocList: mockGetDocList,
  }),
}));

vi.mock('../../../lib/scripts', () => ({
  loadAndRunClientScripts: vi.fn().mockResolvedValue(undefined),
  loadAndRunListClientScripts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../hooks/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => mockUseCurrentWorkspace(),
}));

vi.mock('../../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => mockUseWorkspaces(),
}));

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { full_name: 'Administrator', email: 'admin@example.com' },
    isAuthenticated: true,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

function buildSalesOrderMeta(): DocTypeMeta {
  return {
    name: 'Sales Order',
    module: 'Selling',
    is_submittable: true,
    allow_import: 1,
    fields: [
      { fieldname: 'customer', fieldtype: 'Data', label: 'Customer', in_list_view: true },
      { fieldname: 'status', fieldtype: 'Data', label: 'Status', in_list_view: true },
      { fieldname: 'custom_badge', fieldtype: 'CustomBadge' as DocTypeMeta['fields'][number]['fieldtype'], label: 'Badge' },
      { fieldname: 'customer_note', fieldtype: 'Data', label: 'Customer Note' },
      { fieldname: 'tab_details', fieldtype: 'Tab Break', label: 'Details' },
      { fieldname: 'remarks', fieldtype: 'Data', label: 'Remarks' },
    ],
  };
}

function buildSalesOrderDoc(): Document {
  return {
    name: 'SO-001',
    doctype: 'Sales Order',
    docstatus: 0,
    customer: 'ACME Corp',
    status: 'Draft',
    custom_badge: 'VIP',
    customer_note: 'Handle with care',
    remarks: 'Urgent',
  };
}

describe('Phase 1 Extension Conformance', () => {
  let spies: {
    customFormClose: ReturnType<typeof vi.fn<() => void>>;
    ungroupedButtonClick: ReturnType<typeof vi.fn<(name: string) => void>>;
    groupedButtonClick: ReturnType<typeof vi.fn<(name: string) => void>>;
    bulkActionClick: ReturnType<typeof vi.fn<(names: string[]) => void>>;
    rowActionClick: ReturnType<typeof vi.fn<(name: string) => void>>;
    commandRun: ReturnType<typeof vi.fn<() => void>>;
    scriptOnload: ReturnType<typeof vi.fn<() => void>>;
    scriptRefresh: ReturnType<typeof vi.fn<() => void>>;
    removePanel: (() => void) | null;
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    registerDefaultFieldRenderers();

    spies = {
      customFormClose: vi.fn<() => void>(),
      ungroupedButtonClick: vi.fn<(name: string) => void>(),
      groupedButtonClick: vi.fn<(name: string) => void>(),
      bulkActionClick: vi.fn<(names: string[]) => void>(),
      rowActionClick: vi.fn<(name: string) => void>(),
      commandRun: vi.fn<() => void>(),
      scriptOnload: vi.fn<() => void>(),
      scriptRefresh: vi.fn<() => void>(),
      removePanel: null,
    };

    mockUseCurrentWorkspace.mockReturnValue({
      workspace: {
        name: 'Selling',
        label: 'Selling',
        shortcuts: [],
        widgets: [],
        links: [],
        cards: [],
        quickLists: [],
        sidebarTree: [],
      },
      workspaces: [],
      isLoading: false,
    });

    mockUseWorkspaces.mockReturnValue({
      workspaces: [{ name: 'Selling', label: 'Selling', shortcuts: [], widgets: [], links: [], cards: [], quickLists: [], sidebarTree: [] }],
      isLoading: false,
    });

    mockGetMeta.mockImplementation(async (doctype: string) => ({
      meta: doctype === 'ReadOnly Doc'
        ? { ...buildSalesOrderMeta(), name: 'ReadOnly Doc' }
        : buildSalesOrderMeta(),
      childMetas: {},
    }));

    mockGetDoc.mockImplementation(async (doctype: string, name: string) => ({
      doc: { ...buildSalesOrderDoc(), doctype, name },
      docinfo: {},
    }));

    mockGetList.mockImplementation(async () => ({
      rows: [{ name: 'SO-001', customer: 'ACME Corp', status: 'Draft', docstatus: 0 }],
      totalCount: 1,
      hasMore: false,
    }));

    mockGetCount.mockResolvedValue(1);
    mockClientCall.mockResolvedValue({ message: {} });
    mockAppCall.mockResolvedValue({ message: [] });
    mockGetDocList.mockResolvedValue([]);

    const CustomForm: React.FC<{ doctype: string; name?: string; onClose?: () => void }> = ({
      doctype,
      name,
      onClose,
    }) => (
      <div data-testid="custom-form">
        <span>CustomForm:{doctype}:{name}</span>
        <button type="button" onClick={onClose}>Close Custom Form</button>
      </div>
    );

    const CustomList: React.FC<{ doctype: string }> = ({ doctype }) => (
      <div data-testid="custom-list">CustomList:{doctype}</div>
    );

    const CustomPrint: React.FC<{ doctype: string; name: string }> = ({ doctype, name }) => (
      <div data-testid="custom-print">CustomPrint:{doctype}:{name}</div>
    );

    const CustomBadgeField: React.FC<FieldRendererProps<string>> = ({ value }) => (
      <div data-testid="custom-field-type">BadgeField:{value}</div>
    );

    const CustomerNoteOverride: React.FC<FieldRendererProps<string>> = ({ value }) => (
      <div data-testid="custom-field-override">NoteOverride:{value}</div>
    );

    const CustomNavPanel: React.FC<{ workspace?: string }> = ({ workspace }) => (
      <div data-testid="custom-nav-panel">CustomNavPanel:{workspace}</div>
    );

    const CustomKpiWidget: React.FC<{ widget: WorkspaceWidget; workspace: Workspace }> = ({
      widget,
      workspace,
    }) => (
      <div data-testid="custom-widget">
        CustomWidget:{widget.id}:{workspace.name}
      </div>
    );

    const comprehensiveExtension = defineExtension({
      name: 'conformance-ext',
      apiVersion: '1.0',
      setup(host) {
        host.doctypes.registerForm('Custom Form Doc', CustomForm);
        host.doctypes.registerList('Custom List Doc', CustomList);
        host.doctypes.registerPrint('Custom Print Doc', CustomPrint);
        host.doctypes.setDefaultView('Hidden Form Doc', 'hidden');
        host.doctypes.setDefaultView('Hidden List Doc', 'hidden');
        host.doctypes.setDefaultView('ReadOnly Doc', 'readonly');

        host.fields.register('CustomBadge', CustomBadgeField);
        host.fields.registerOverride('Sales Order', 'customer_note', CustomerNoteOverride);

        host.nav.addItem({ label: 'Ext Nav Link', route: '/ext-route', workspace: 'Selling' });
        host.nav.addSlot('panel-header', <div data-testid="nav-header-slot">Ext Panel Header</div>);
        spies.removePanel = host.nav.registerPanel(CustomNavPanel);

        host.routes.add({
          path: '/ext-route',
          element: <div data-testid="ext-route-page">Extension Route Page</div>,
        });

        host.forms.addButton('Sales Order', {
          label: 'Sync Now',
          onClick: (frm) => spies.ungroupedButtonClick(frm.doc.name),
          condition: () => true,
        });
        host.forms.addButton('Sales Order', {
          label: 'Hidden Action',
          onClick: vi.fn(),
          condition: () => false,
        });
        host.forms.addButton('Sales Order', {
          label: 'Push Invoice',
          group: 'ExtActions',
          onClick: (frm) => spies.groupedButtonClick(frm.doc.name),
        });

        host.forms.addSlot('Sales Order', 'before-fields', <div data-testid="slot-before-fields">Before Fields Slot</div>);
        host.forms.addSlot('Sales Order', 'after-fields', <div data-testid="slot-after-fields">After Fields Slot</div>);
        host.forms.addSlot('Sales Order', 'sidebar', <div data-testid="slot-sidebar">Sidebar Slot</div>);
        host.forms.addSlot('Sales Order', 'tab:Details', <div data-testid="slot-tab-details">Details Tab Slot</div>);

        host.lists.addBulkAction('Sales Order', {
          label: 'Approve Selected',
          onClick: (names) => spies.bulkActionClick(names),
          condition: (names) => names.length > 0,
        });
        host.lists.addRowAction('Sales Order', {
          label: 'Duplicate Order',
          onClick: (name) => spies.rowActionClick(name),
        });

        host.commands.add({
          label: 'Open Ext Dashboard',
          group: 'Extension',
          shortcut: '⌘E',
          onRun: () => spies.commandRun(),
        });

        host.widgets.register('custom_kpi', CustomKpiWidget);

        host.scripts.on('Sales Order', {
          onload: () => spies.scriptOnload(),
          refresh: () => spies.scriptRefresh(),
        });
      },
    });

    const result = await installExtension(comprehensiveExtension);
    expect(result.ok).toBe(true);
  });

  afterEach(() => {
    cleanup();
    DocTypeRegistry.clear();
    FieldRegistry.clear();
    NavRegistry.clear();
    RouteRegistry.clear();
    FormRegistry.clear();
    ListRegistry.clear();
    CommandRegistry.clear();
    WidgetRegistry.clear();
    ScriptRegistry.clear();
  });

  it('maintains stable snapshots between mutations across all subscribable registries', () => {
    expect(RouteRegistry.getSnapshot()).toBe(RouteRegistry.getSnapshot());
    expect(CommandRegistry.getSnapshot()).toBe(CommandRegistry.getSnapshot());
    expect(DocTypeRegistry.getSnapshot()).toBe(DocTypeRegistry.getSnapshot());
    expect(WidgetRegistry.getSnapshot()).toBe(WidgetRegistry.getSnapshot());
    expect(FormRegistry.getButtons('Sales Order')).toBe(FormRegistry.getButtons('Sales Order'));
    expect(FormRegistry.getSlotContent('Sales Order', 'sidebar')).toBe(FormRegistry.getSlotContent('Sales Order', 'sidebar'));
    expect(ListRegistry.getBulkActions('Sales Order')).toBe(ListRegistry.getBulkActions('Sales Order'));
    expect(ListRegistry.getRowActions('Sales Order')).toBe(ListRegistry.getRowActions('Sales Order'));
  });

  it('renders custom Form, hidden Form (no API fetch), and readonly Form', async () => {
    const { unmount } = render(
      <MemoryRouter>
        <SmartForm doctype="Custom Form Doc" name="CF-001" onClose={spies.customFormClose} />
      </MemoryRouter>
    );
    expect(screen.getByTestId('custom-form')).toHaveTextContent('CustomForm:Custom Form Doc:CF-001');
    fireEvent.click(screen.getByRole('button', { name: 'Close Custom Form' }));
    expect(spies.customFormClose).toHaveBeenCalledTimes(1);
    unmount();

    // Hidden Form: must NOT trigger getMeta / getDoc
    mockGetMeta.mockClear();
    mockGetDoc.mockClear();
    const hiddenRender = render(
      <MemoryRouter>
        <SmartForm doctype="Hidden Form Doc" name="HF-001" />
      </MemoryRouter>
    );
    expect(screen.getByText('Not available in default view')).toBeInTheDocument();
    expect(mockGetMeta).not.toHaveBeenCalled();
    expect(mockGetDoc).not.toHaveBeenCalled();
    hiddenRender.unmount();

    // ReadOnly Form: suppresses mutation actions and disables fields
    render(
      <MemoryRouter>
        <SmartForm doctype="ReadOnly Doc" name="RO-001" />
      </MemoryRouter>
    );
    expect(await screen.findByText('Edit ReadOnly Doc')).toBeInTheDocument();
    expect(screen.getByDisplayValue('ACME Corp')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Update' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel Document' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Amend' })).toBeNull();
  });

  it('renders SmartForm buttons, slots, field renderers, and runs client scripts', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <SmartForm doctype="Sales Order" name="SO-001" />
      </MemoryRouter>
    );

    expect(await screen.findByTestId('custom-field-type')).toHaveTextContent('BadgeField:VIP');
    expect(screen.getByTestId('custom-field-override')).toHaveTextContent('NoteOverride:Handle with care');
    expect(screen.getByTestId('slot-before-fields')).toBeInTheDocument();
    expect(screen.getByTestId('slot-after-fields')).toBeInTheDocument();
    expect(screen.getByTestId('slot-sidebar')).toBeInTheDocument();

    // Switch to Details tab to verify tab:Details slot
    await user.click(screen.getByRole('tab', { name: 'Details' }));
    expect(await screen.findByTestId('slot-tab-details')).toBeInTheDocument();

    // Ungrouped button vs hidden-by-condition button
    expect(screen.queryByRole('button', { name: 'Hidden Action' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Sync Now' }));
    expect(spies.ungroupedButtonClick).toHaveBeenCalledWith('SO-001');

    // Grouped button dropdown
    await user.click(screen.getByRole('button', { name: 'ExtActions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Push Invoice' }));
    expect(spies.groupedButtonClick).toHaveBeenCalledWith('SO-001');

    expect(spies.scriptOnload).toHaveBeenCalled();
    expect(spies.scriptRefresh).toHaveBeenCalled();
  });

  it('renders custom List, hidden List (no API fetch), readonly List, and bulk/row actions', async () => {
    const user = userEvent.setup();

    const customRender = render(
      <MemoryRouter initialEntries={['/doctype/Custom List Doc']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('custom-list')).toHaveTextContent('CustomList:Custom List Doc');
    customRender.unmount();

    // Hidden List: must NOT trigger getMeta / getList
    mockGetMeta.mockClear();
    mockGetList.mockClear();
    const hiddenRender = render(
      <MemoryRouter initialEntries={['/doctype/Hidden List Doc']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText('Not available in default view')).toBeInTheDocument();
    expect(mockGetMeta).not.toHaveBeenCalled();
    expect(mockGetList).not.toHaveBeenCalled();
    hiddenRender.unmount();

    // ReadOnly List: hides New, Import, Delete; keeps Export
    const roRender = render(
      <MemoryRouter initialEntries={['/doctype/ReadOnly Doc']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText('SO-001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New ReadOnly Doc/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Import/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Export/i })).toBeInTheDocument();
    roRender.unmount();

    // Default Sales Order List with bulk & row actions
    render(
      <MemoryRouter initialEntries={['/doctype/Sales Order']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText('SO-001')).toBeInTheDocument();

    // Select first row checkbox to surface bulk action
    const checkboxes = screen.getAllByRole('checkbox');
    await user.click(checkboxes[1]);
    await user.click(screen.getByRole('button', { name: 'Approve Selected' }));
    expect(spies.bulkActionClick).toHaveBeenCalledWith(['SO-001']);

    // Open row menu and click registered row action
    const rowMenuButton = screen.getByRole('button', { name: 'Actions for SO-001' });
    await user.click(rowMenuButton);
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate Order' }));
    expect(spies.rowActionClick).toHaveBeenCalledWith('SO-001');
  });

  it('renders custom Print override without calling Frappe print APIs', () => {
    mockGetDocList.mockClear();
    mockAppCall.mockClear();

    render(<PrintPreview doctype="Custom Print Doc" name="CP-001" />);
    expect(screen.getByTestId('custom-print')).toHaveTextContent('CustomPrint:Custom Print Doc:CP-001');
    expect(mockGetDocList).not.toHaveBeenCalled();
    expect(mockAppCall).not.toHaveBeenCalled();
  });

  it('renders and executes CommandPalette extension commands', async () => {
    const user = userEvent.setup();
    const OpenTrigger: React.FC = () => {
      const { setOpen } = useCommand();
      React.useEffect(() => {
        setOpen(true);
      }, [setOpen]);
      return null;
    };

    render(
      <MemoryRouter>
        <CommandProvider>
          <OpenTrigger />
          <CommandPalette />
        </CommandProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Open Ext Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Extension')).toBeInTheDocument();

    // Filter to extension command — CommandEmpty must NOT render
    const input = screen.getByPlaceholderText('Search anything...');
    await user.type(input, 'Ext Dashboard');
    await waitFor(() => {
      expect(screen.queryByText('No results found.')).toBeNull();
      expect(screen.getByText('Open Ext Dashboard')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Open Ext Dashboard'));
    expect(spies.commandRun).toHaveBeenCalledTimes(1);
  });

  it('renders custom WorkspaceDashboard widget via WidgetRegistry', () => {
    const workspace: Workspace = {
      name: 'Selling',
      label: 'Selling',
      shortcuts: [],
      widgets: [
        {
          id: 'kpi-1',
          type: 'custom_kpi' as WorkspaceWidget['type'],
          data: { col: 6 },
        },
      ],
      links: [],
      cards: [],
      quickLists: [],
      sidebarTree: [],
    };

    render(
      <MemoryRouter>
        <WorkspaceDashboard workspace={workspace} onShortcutClick={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.getByTestId('custom-widget')).toHaveTextContent('CustomWidget:kpi-1:Selling');
  });

  it('renders NavPanel override and reactively reveals nav items and slots on cleanup', () => {
    render(
      <MemoryRouter>
        <SidebarProvider>
          <NavPanel />
        </SidebarProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('custom-nav-panel')).toHaveTextContent('CustomNavPanel:Selling');

    act(() => {
      spies.removePanel?.();
    });

    expect(screen.getByTestId('nav-header-slot')).toHaveTextContent('Ext Panel Header');
    expect(screen.getByText('Ext Nav Link')).toBeInTheDocument();
  });

  it('matches extension routes before the catch-all route and warns on duplicates', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const TestRouterView: React.FC = () => {
      const extensionRoutes = useExtensionRoutes();
      const merged = useMemo<RouteObject[]>(() => {
        const wrapped: RouteObject[] = extensionRoutes.map((r) => ({
          path: r.path,
          element: <ExtensionErrorBoundary extensionName="route">{r.element}</ExtensionErrorBoundary>,
        }));
        const catchAllIdx = coreRoutes.findIndex((r) => r.path === '*');
        return [
          ...coreRoutes.slice(0, catchAllIdx),
          ...wrapped,
          ...coreRoutes.slice(catchAllIdx),
        ];
      }, [extensionRoutes]);
      return useRoutes(merged);
    };

    const { unmount } = render(
      <MemoryRouter initialEntries={['/ext-route']}>
        <TestRouterView />
      </MemoryRouter>
    );

    expect(screen.getByTestId('ext-route-page')).toHaveTextContent('Extension Route Page');

    // Duplicate path warning & replacement
    act(() => {
      RouteRegistry.add({
        path: '/ext-route',
        element: <div data-testid="ext-route-page-v2">Replacement Route Page</div>,
      });
    });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('/ext-route'));
    expect(screen.getByTestId('ext-route-page-v2')).toHaveTextContent('Replacement Route Page');
    unmount();
    warnSpy.mockRestore();
  });
});
