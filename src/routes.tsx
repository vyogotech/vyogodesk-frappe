import { Suspense, lazy, type ReactNode } from 'react';
import type { RouteObject } from 'react-router-dom';
import { HomeRedirect } from './components/HomeRedirect';
import { BuiltInPageSlot } from './components/BuiltInPageSlot';
import { ExtensionErrorBoundary } from './core/registry/ExtensionErrorBoundary';
import { normalizeRoutePath, type ExtensionRoute } from './core/registry/RouteRegistry';
import NotFound from './pages/NotFound';

const WorkspaceView = lazy(() => import('./components/WorkspaceView'));
const PersonalDashboard = lazy(() => import('./components/views/PersonalDashboard'));
const DesktopView = lazy(() => import('./components/views/DesktopView'));
const DashboardView = lazy(() => import('./components/views/DashboardView'));
const SmartList = lazy(() => import('./views/lists/SmartList'));
const SmartForm = lazy(() => import('./views/forms/SmartForm'));
const PrintView = lazy(() => import('./pages/PrintView'));
const ReportView = lazy(() => import('./pages/ReportView'));
const PageView = lazy(() => import('./pages/PageView'));
const FileManager = lazy(() => import('./components/views/FileManager'));

function withSuspense(element: ReactNode): ReactNode {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-16">
          <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
        </div>
      }
    >
      {element}
    </Suspense>
  );
}

/**
 * Merges extension-registered routes with the core route table.
 *
 * Extension routes override any built-in route sharing the same path and are matched before
 * the catch-all `*` route. Each extension route renders inside `ExtensionErrorBoundary`.
 */
export function mergeAppRoutes(
  coreRoutes: readonly RouteObject[],
  extensionRoutes: readonly ExtensionRoute[]
): RouteObject[] {
  if (extensionRoutes.length === 0) return [...coreRoutes];

  const overriddenPaths = new Set(extensionRoutes.map((r) => normalizeRoutePath(r.path)));
  const extNonCatchAll: RouteObject[] = [];
  const extCatchAll: RouteObject[] = [];

  for (const extRoute of extensionRoutes) {
    const extName = extRoute.extensionName ?? 'route';
    const normPath = normalizeRoutePath(extRoute.path);
    const wrapped: RouteObject = {
      path: extRoute.path,
      element: (
        <ExtensionErrorBoundary key={`${extName}:${normPath}`} extensionName={extName}>
          {extRoute.element}
        </ExtensionErrorBoundary>
      ),
    };
    if (normPath === '*') {
      extCatchAll.push(wrapped);
    } else {
      extNonCatchAll.push(wrapped);
    }
  }

  const coreNonCatchAll: RouteObject[] = [];
  const coreCatchAll: RouteObject[] = [];

  for (const route of coreRoutes) {
    const norm = normalizeRoutePath(route.path);
    if (norm === '*') {
      coreCatchAll.push(route);
    } else if (!overriddenPaths.has(norm)) {
      coreNonCatchAll.push(route);
    }
  }

  return [
    ...extNonCatchAll,
    ...coreNonCatchAll,
    ...(extCatchAll.length > 0 ? extCatchAll : coreCatchAll),
  ];
}

/**
 * The authenticated app's route table, as a plain array (W0.12) so RouteRegistry (1C, Wave 1)
 * can extend or override entries without App.tsx changing shape again.
 *
 * `/doctype/:doctype/kanban` and `/doctype/:doctype/calendar` mount `SmartList` with
 * `initialView` so Kanban and Calendar views share server-side filters, date ranges,
 * submittable tabs, and the split-view Sheet with the standard List view.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <HomeRedirect /> },
  { path: '/login', element: <HomeRedirect /> },
  {
    path: '/my-day',
    element: <BuiltInPageSlot pageId="my-day" fallback={withSuspense(<PersonalDashboard />)} />,
  },
  {
    path: '/desktop',
    element: <BuiltInPageSlot pageId="desktop" fallback={withSuspense(<DesktopView />)} />,
  },
  {
    path: '/dashboard',
    element: <BuiltInPageSlot pageId="dashboard" fallback={withSuspense(<DashboardView />)} />,
  },
  {
    path: '/dashboard/:dashboardName',
    element: (
      <BuiltInPageSlot
        pageId="dashboard"
        pageNameParam="dashboardName"
        fallback={withSuspense(<DashboardView />)}
      />
    ),
  },
  {
    path: '/workspace/:workspaceName',
    element: (
      <BuiltInPageSlot
        pageId="workspace"
        pageNameParam="workspaceName"
        fallback={withSuspense(<WorkspaceView />)}
      />
    ),
  },
  { path: '/doctype/:doctype', element: withSuspense(<SmartList />) },
  { path: '/doctype/:doctype/kanban', element: withSuspense(<SmartList initialView="kanban" />) },
  { path: '/doctype/:doctype/calendar', element: withSuspense(<SmartList initialView="calendar" />) },
  { path: '/doctype/:doctype/sheet', element: withSuspense(<SmartList initialView="sheet" />) },
  { path: '/doctype/:doctype/gantt', element: withSuspense(<SmartList initialView="gantt" />) },
  { path: '/doctype/:doctype/print/:name', element: withSuspense(<PrintView />) },
  { path: '/doctype/:doctype/:name', element: withSuspense(<SmartForm />) },
  { path: '/reports/:reportName', element: withSuspense(<ReportView />) },
  { path: '/page/:pageName', element: withSuspense(<PageView />) },
  {
    path: '/files',
    element: <BuiltInPageSlot pageId="files" fallback={withSuspense(<FileManager />)} />,
  },
  // ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE
  {
    path: '*',
    element: <BuiltInPageSlot pageId="not-found" fallback={<NotFound />} />,
  },
];
