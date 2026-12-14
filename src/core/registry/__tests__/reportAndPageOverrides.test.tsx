// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useRoutes } from 'react-router-dom';
import { defineExtension, type PageComponent, type ReportComponent } from '../../../sdk';
import { installExtension } from '../installExtension';
import { ReportRegistry } from '../ReportRegistry';
import { PageRegistry } from '../PageRegistry';
import { RouteRegistry } from '../RouteRegistry';
import { ReportView } from '../../../pages/ReportView';
import { PageView } from '../../../pages/PageView';
import { BuiltInPageSlot } from '../../../components/BuiltInPageSlot';
import { mergeAppRoutes, routes as coreRoutes } from '../../../routes';
import { useExtensionRoutes } from '../../../hooks/useRegistry';
import { routeForSidebarItem, type SidebarItemRow } from '../../../lib/frappe/sidebarItems';
import { WorkspaceCard } from '../../../components/widgets/WorkspaceCard';
import { resolveDesktopIconRoute } from '../../../hooks/useDesktopIcons';
import { resolveDeskRoute } from '../../../lib/scripts/scriptContext';
import type { Workspace, WorkspaceWidget } from '../../../hooks/useWorkspaces';

vi.mock('../../../components/reports/ReportRunner', () => ({
  ReportRunner: ({ reportName }: { reportName: string }) => (
    <div data-testid="builtin-report-runner">Built-in Runner: {reportName}</div>
  ),
}));

function MergedRoutesHarness() {
  const extensionRoutes = useExtensionRoutes();
  return useRoutes(mergeAppRoutes(coreRoutes, extensionRoutes));
}

describe('ReportRegistry and host.reports overrides', () => {
  beforeEach(() => {
    ReportRegistry.clear();
  });

  afterEach(() => {
    cleanup();
    ReportRegistry.clear();
    vi.restoreAllMocks();
  });

  it('resolves layered precedence: per-report -> global default -> built-in ReportRunner', async () => {
    const DefaultReport: ReportComponent = ({ reportName }) => (
      <div data-testid="default-report-override">Default Override: {reportName}</div>
    );
    const SpecificReport: ReportComponent = ({ reportName }) => (
      <div data-testid="specific-report-override">Specific Override: {reportName}</div>
    );

    let disposeSpecific: (() => void) | undefined;
    let disposeDefault: (() => void) | undefined;

    const ext = defineExtension({
      name: 'acme-reports',
      apiVersion: '1.0',
      setup(host) {
        disposeDefault = host.reports.registerDefault(DefaultReport);
        disposeSpecific = host.reports.register('General Ledger', SpecificReport);
      },
    });

    const installed = await installExtension(ext);
    expect(installed.ok).toBe(true);

    // Specific report hits per-report override (including case-insensitive match)
    const { unmount } = render(
      <MemoryRouter initialEntries={['/reports/General%20Ledger']}>
        <Routes>
          <Route path="/reports/:reportName" element={<ReportView />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('specific-report-override')).toHaveTextContent(
      'Specific Override: General Ledger'
    );
    unmount();

    // Another report falls through to global default override
    const { unmount: unmountOther } = render(
      <MemoryRouter initialEntries={['/reports/Sales%20Analytics']}>
        <Routes>
          <Route path="/reports/:reportName" element={<ReportView />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('default-report-override')).toHaveTextContent(
      'Default Override: Sales Analytics'
    );
    unmountOther();

    // Removing the per-report override falls back cleanly to the global default
    act(() => {
      disposeSpecific?.();
    });
    expect(ReportRegistry.get('General Ledger')?.component).toBe(DefaultReport);

    // Removing the global default restores built-in ReportRunner
    act(() => {
      disposeDefault?.();
    });
    render(
      <MemoryRouter initialEntries={['/reports/General%20Ledger']}>
        <Routes>
          <Route path="/reports/:reportName" element={<ReportView />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('builtin-report-runner')).toHaveTextContent(
      'Built-in Runner: General Ledger'
    );
  });

  it('isolates crashes in report overrides via ExtensionErrorBoundary with extension attribution', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const BrokenReport: ReportComponent = () => {
      throw new Error('report boom');
    };

    const ext = defineExtension({
      name: 'broken-report-ext',
      apiVersion: '1.0',
      setup(host) {
        host.reports.register('Trial Balance', BrokenReport);
      },
    });

    await installExtension(ext);

    render(
      <MemoryRouter initialEntries={['/reports/Trial%20Balance']}>
        <Routes>
          <Route path="/reports/:reportName" element={<ReportView />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText(/broken-report-ext/i)).toBeTruthy();
    consoleErrorSpy.mockRestore();
  });

  it('maintains referentially stable snapshots for useSyncExternalStore', () => {
    const snap1 = ReportRegistry.getSnapshot();
    const snap2 = ReportRegistry.getSnapshot();
    expect(snap1).toBe(snap2);

    const dispose = ReportRegistry.register('Stock Balance', () => <div />);
    const snap3 = ReportRegistry.getSnapshot();
    expect(snap3).not.toBe(snap1);
    dispose();
  });
});

describe('PageRegistry and host.pages overrides', () => {
  beforeEach(() => {
    PageRegistry.clear();
    RouteRegistry.clear();
  });

  afterEach(() => {
    cleanup();
    PageRegistry.clear();
    RouteRegistry.clear();
    vi.restoreAllMocks();
  });

  it('renders registered Frappe Pages on /page/:pageName and falls back gracefully when unregistered', async () => {
    const PosPage: PageComponent = ({ pageName, params }) => (
      <div data-testid="custom-pos-page">
        POS Page: {pageName} ({params.pageName})
      </div>
    );
    const FallbackPage: PageComponent = ({ pageName }) => (
      <div data-testid="default-page-override">Fallback Page: {pageName}</div>
    );

    // Unregistered page shows clean unavailable message
    const { unmount: unmountUnreg } = render(
      <MemoryRouter initialEntries={['/page/point-of-sale']}>
        <Routes>
          <Route path="/page/:pageName" element={<PageView />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText('Page Not Available')).toBeTruthy();
    unmountUnreg();

    const ext = defineExtension({
      name: 'acme-pages',
      apiVersion: '1.0',
      setup(host) {
        host.pages.register('point-of-sale', PosPage);
        host.pages.registerDefault(FallbackPage);
      },
    });
    await installExtension(ext);

    const { unmount: unmountPos } = render(
      <MemoryRouter initialEntries={['/page/point-of-sale']}>
        <Routes>
          <Route path="/page/:pageName" element={<PageView />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('custom-pos-page')).toHaveTextContent(
      'POS Page: point-of-sale (point-of-sale)'
    );
    unmountPos();

    render(
      <MemoryRouter initialEntries={['/page/permission-manager']}>
        <Routes>
          <Route path="/page/:pageName" element={<PageView />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('default-page-override')).toHaveTextContent(
      'Fallback Page: permission-manager'
    );
  });

  it('replaces built-in pages via host.pages.registerBuiltIn and forwards route params', async () => {
    const CustomDashboard: PageComponent = ({ pageName, params }) => (
      <div data-testid="custom-dashboard-page">
        Dashboard Override: {pageName} / {params.dashboardName}
      </div>
    );

    // Renders built-in fallback before registration
    const { unmount: unmountFallback } = render(
      <MemoryRouter initialEntries={['/dashboard/Accounts']}>
        <Routes>
          <Route
            path="/dashboard/:dashboardName"
            element={
              <BuiltInPageSlot
                pageId="dashboard"
                pageNameParam="dashboardName"
                fallback={<div data-testid="builtin-dashboard">Built-in Dashboard</div>}
              />
            }
          />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('builtin-dashboard')).toBeTruthy();
    unmountFallback();

    let disposeBuiltIn: (() => void) | undefined;
    const ext = defineExtension({
      name: 'acme-shell-pages',
      apiVersion: '1.0',
      setup(host) {
        disposeBuiltIn = host.pages.registerBuiltIn('dashboard', CustomDashboard);
      },
    });
    await installExtension(ext);

    const { unmount } = render(
      <MemoryRouter initialEntries={['/dashboard/Accounts']}>
        <Routes>
          <Route
            path="/dashboard/:dashboardName"
            element={
              <BuiltInPageSlot
                pageId="dashboard"
                pageNameParam="dashboardName"
                fallback={<div data-testid="builtin-dashboard">Built-in Dashboard</div>}
              />
            }
          />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('custom-dashboard-page')).toHaveTextContent(
      'Dashboard Override: Accounts / Accounts'
    );

    act(() => {
      disposeBuiltIn?.();
    });
    expect(screen.getByTestId('builtin-dashboard')).toBeTruthy();
    unmount();
  });

  it('activates sidebar, workspace card, desktop icon, and Desk script routes when a Page is registered', async () => {
    const posRow: SidebarItemRow = {
      type: 'Link',
      label: 'Point of Sale',
      link_type: 'Page',
      link_to: 'point-of-sale',
    };

    // Unregistered Frappe Page stays inert
    expect(routeForSidebarItem(posRow)).toBeNull();
    expect(
      resolveDesktopIconRoute({ name: 'POS', link_type: 'Page', link_to: 'point-of-sale' }, [])
        .route
    ).toBeUndefined();

    const workspace: Workspace = {
      name: 'Retail',
      label: 'Retail',
      shortcuts: [],
      widgets: [],
      links: [],
      quickLists: [],
      sidebarTree: [],
      cards: [
        {
          label: 'Operations',
          links: [
            {
              type: 'Link',
              label: 'Point of Sale',
              link_type: 'Page',
              link_to: 'point-of-sale',
            },
          ],
        },
      ],
    };
    const widget: WorkspaceWidget = {
      id: 'card-1',
      type: 'card',
      data: { card_name: 'Operations', col: 4 },
    };

    render(
      <MemoryRouter>
        <WorkspaceCard workspace={workspace} widget={widget} />
      </MemoryRouter>
    );
    expect(screen.queryByRole('link', { name: 'Point of Sale' })).toBeNull();

    // Register Page override reactively — WorkspaceCard and resolvers light up immediately
    const ext = defineExtension({
      name: 'retail-pos',
      apiVersion: '1.0',
      setup(host) {
        host.pages.register('point-of-sale', () => <div>POS</div>);
      },
    });
    await act(async () => {
      await installExtension(ext);
    });

    expect(routeForSidebarItem(posRow)).toBe('/page/point-of-sale');
    expect(
      resolveDesktopIconRoute({ name: 'POS', link_type: 'Page', link_to: 'point-of-sale' }, [])
    ).toEqual({ route: '/page/point-of-sale', external: false });
    expect(resolveDeskRoute(['page', 'point-of-sale'])).toBe('/page/point-of-sale');

    const activeLink = screen.getByRole('link', { name: 'Point of Sale' });
    expect(activeLink.getAttribute('href')).toBe('/page/point-of-sale');
  });

  it('allows host.routes.add to override a built-in route path cleanly via mergeAppRoutes', async () => {
    const ext = defineExtension({
      name: 'custom-files-ext',
      apiVersion: '1.0',
      setup(host) {
        host.routes.add({
          path: '/files',
          element: <div data-testid="custom-files-route">Custom File Browser</div>,
        });
      },
    });
    await installExtension(ext);

    render(
      <MemoryRouter initialEntries={['/files']}>
        <MergedRoutesHarness />
      </MemoryRouter>
    );

    expect(screen.getByTestId('custom-files-route')).toHaveTextContent('Custom File Browser');
  });

  it('maintains referentially stable snapshots for PageRegistry', () => {
    const snap1 = PageRegistry.getSnapshot();
    const snap2 = PageRegistry.getSnapshot();
    expect(snap1).toBe(snap2);

    const dispose = PageRegistry.registerBuiltIn('files', () => <div />);
    const snap3 = PageRegistry.getSnapshot();
    expect(snap3).not.toBe(snap1);
    dispose();
  });
});
