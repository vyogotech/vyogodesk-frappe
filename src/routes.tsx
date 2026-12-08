import { Suspense, lazy, type ReactNode } from 'react';
import type { RouteObject } from 'react-router-dom';
import { HomeRedirect } from './components/HomeRedirect';
import NotFound from './pages/NotFound';

const WorkspaceView = lazy(() => import('./components/WorkspaceView'));
const DesktopView = lazy(() => import('./components/views/DesktopView'));
const DashboardView = lazy(() => import('./components/views/DashboardView'));
const BankingView = lazy(() => import('./components/views/BankingView'));
const SmartList = lazy(() => import('./views/lists/SmartList'));
const SmartForm = lazy(() => import('./views/forms/SmartForm'));
const PrintView = lazy(() => import('./pages/PrintView'));
const ReportView = lazy(() => import('./pages/ReportView'));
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
 * The authenticated app's route table, as a plain array (W0.12) so RouteRegistry (1C, Wave 1)
 * can become the actual source of this list without App.tsx changing shape again.
 *
 * `/doctype/:doctype/kanban` and `/doctype/:doctype/calendar` mount `SmartList` with
 * `initialView` so Kanban and Calendar views share server-side filters, date ranges,
 * submittable tabs, and the split-view Sheet with the standard List view.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <HomeRedirect /> },
  { path: '/desktop', element: withSuspense(<DesktopView />) },
  { path: '/banking', element: withSuspense(<BankingView />) },
  { path: '/banking/*', element: withSuspense(<BankingView />) },
  { path: '/dashboard', element: withSuspense(<DashboardView />) },
  { path: '/dashboard/:dashboardName', element: withSuspense(<DashboardView />) },
  { path: '/workspace/:workspaceName', element: withSuspense(<WorkspaceView />) },
  { path: '/doctype/:doctype', element: withSuspense(<SmartList />) },
  { path: '/doctype/:doctype/kanban', element: withSuspense(<SmartList initialView="kanban" />) },
  { path: '/doctype/:doctype/calendar', element: withSuspense(<SmartList initialView="calendar" />) },
  { path: '/doctype/:doctype/print/:name', element: withSuspense(<PrintView />) },
  { path: '/doctype/:doctype/:name', element: withSuspense(<SmartForm />) },
  { path: '/reports/:reportName', element: withSuspense(<ReportView />) },
  { path: '/files', element: withSuspense(<FileManager />) },
  // ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE
  { path: '*', element: <NotFound /> },
];
