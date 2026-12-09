// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DesktopView } from '../DesktopView';
import { buildDesktopTiles } from '../../../hooks/useDesktopIcons';
import type { Workspace } from '../../../hooks/useWorkspaces';

const { callMock } = vi.hoisted(() => ({
  callMock: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: callMock,
  }),
}));

const MOCK_WORKSPACES: Workspace[] = [
  {
    name: 'Home',
    label: 'Home',
    icon: 'home',
    shortcuts: [],
    widgets: [],
    links: [],
    cards: [],
    quickLists: [],
    sidebarTree: [],
  },
  {
    name: 'Accounting',
    label: 'Accounting',
    icon: 'accounting',
    shortcuts: [],
    widgets: [],
    links: [],
    cards: [],
    quickLists: [],
    sidebarTree: [],
  },
  {
    name: 'Stock',
    label: 'Stock',
    icon: 'stock',
    shortcuts: [],
    widgets: [],
    links: [],
    cards: [],
    quickLists: [],
    sidebarTree: [],
  },
];

vi.mock('../../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({
    workspaces: MOCK_WORKSPACES,
    isLoading: false,
    error: null,
  }),
}));

describe('Desktop App Icons (buildDesktopTiles & DesktopView)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it('builds installed app tiles and falls back to Workspace tiles when Desktop Icon records are empty', () => {
    const { appTiles, iconTiles } = buildDesktopTiles(
      [
        {
          name: 'erpnext',
          title: 'ERPNext',
          logo: '/assets/erpnext/images/erpnext-logo.svg',
          route: '/desk/home',
        },
      ],
      [],
      MOCK_WORKSPACES
    );

    expect(appTiles).toHaveLength(1);
    expect(appTiles[0]).toMatchObject({
      label: 'ERPNext',
      logoUrl: '/assets/erpnext/images/erpnext-logo.svg',
      route: '/workspace/Home',
      external: false,
    });
    expect(iconTiles.map((t) => t.label)).toEqual(['Home', 'Accounting', 'Stock']);
  });

  it('renders Frappe Desktop Icon folders, hides hidden icons, supports search, pinning, and folder opening', async () => {
    const user = userEvent.setup();

    callMock.mockImplementation(async (method: string) => {
      if (method === 'frappe.apps.get_apps') {
        return [
          {
            name: 'erpnext',
            title: 'ERPNext',
            logo: '/assets/erpnext/images/erpnext-logo.svg',
            route: '/desk/home',
          },
        ];
      }
      if (method === 'frappe.client.get_list') {
        return [
          {
            name: 'icon-folder',
            label: 'Operations',
            icon_type: 'Folder',
            idx: 1,
            hidden: 0,
          },
          {
            name: 'icon-stock',
            label: 'Stock',
            icon_type: 'Link',
            link_type: 'Workspace Sidebar',
            link_to: 'Stock',
            parent_icon: 'icon-folder',
            idx: 2,
            hidden: 0,
          },
          {
            name: 'icon-accounting',
            label: 'Accounting',
            icon_type: 'Link',
            link_type: 'Workspace Sidebar',
            link_to: 'Accounting',
            idx: 3,
            hidden: 0,
          },
          {
            name: 'icon-hidden',
            label: 'Secret Module',
            icon_type: 'Link',
            link_type: 'Workspace Sidebar',
            link_to: 'Secret',
            idx: 4,
            hidden: 1,
          },
        ];
      }
      return [];
    });

    render(
      <MemoryRouter initialEntries={['/desktop']}>
        <Routes>
          <Route path="/desktop" element={<DesktopView />} />
          <Route
            path="/workspace/:workspaceName"
            element={<div data-testid="workspace-dest">Workspace Loaded</div>}
          />
        </Routes>
      </MemoryRouter>
    );

    // Installed app + non-hidden Desktop Icons render; hidden icon omitted
    expect(await screen.findByText('ERPNext')).toBeInTheDocument();
    expect(screen.getByText('Operations')).toBeInTheDocument();
    expect(screen.getByText('Accounting')).toBeInTheDocument();
    expect(screen.queryByText('Secret Module')).not.toBeInTheDocument();

    // Pin Accounting -> Pinned section appears
    await user.click(screen.getByRole('button', { name: 'Pin Accounting' }));
    expect(screen.getByRole('region', { name: 'Pinned apps and workspaces' })).toBeInTheDocument();

    // Open Folder -> child icon appears inside dialog -> clicking navigates to Stock workspace
    await user.click(screen.getByText('Operations'));
    const stockBtn = await screen.findByText('Stock');
    await user.click(stockBtn);

    await waitFor(() => {
      expect(screen.getByTestId('workspace-dest')).toBeInTheDocument();
    });
  });

  it('routes Frappe HR (/desk/people) to its app workspace via Module Def instead of Home', () => {
    const appModules = new Map<string, Set<string>>([
      ['hrms', new Set(['hr', 'payroll'])],
      ['erpnext', new Set(['accounts', 'stock'])],
    ]);
    const workspacesWithModules = [
      {
        name: 'Home',
        label: 'Home',
        module: 'Setup',
        shortcuts: [],
        widgets: [],
        links: [],
        cards: [],
        quickLists: [],
        sidebarTree: [],
      },
      {
        name: 'Accounting',
        label: 'Accounting',
        module: 'Accounts',
        shortcuts: [],
        widgets: [],
        links: [],
        cards: [],
        quickLists: [],
        sidebarTree: [],
      },
      {
        name: 'HR Setup',
        label: 'HR Setup',
        module: 'HR',
        shortcuts: [],
        widgets: [],
        links: [],
        cards: [],
        quickLists: [],
        sidebarTree: [],
      },
    ];

    const { appTiles } = buildDesktopTiles(
      [
        { name: 'erpnext', title: 'ERPNext', route: '/desk/home' },
        { name: 'hrms', title: 'Frappe HR', route: '/desk/people' },
      ],
      [],
      workspacesWithModules,
      appModules
    );

    expect(appTiles.find((t) => t.appName === 'erpnext')).toMatchObject({
      route: '/workspace/Home',
      workspaceName: 'Home',
    });
    expect(appTiles.find((t) => t.appName === 'hrms')).toMatchObject({
      route: '/workspace/HR%20Setup',
      workspaceName: 'HR Setup',
      external: false,
    });
  });
});
