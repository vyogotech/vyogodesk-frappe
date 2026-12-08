import { Suspense, lazy, type ReactNode } from 'react';
import type { RouteObject } from 'react-router-dom';
import { HomeRedirect } from '@/components/HomeRedirect';
import NotFound from '@/pages/NotFound';

const WorkspaceView = lazy(() => import('@/components/WorkspaceView'));
const SmartList = lazy(() => import('@/views/lists/SmartList'));
const SmartForm = lazy(() => import('@/views/forms/SmartForm'));
const PrintView = lazy(() => import('@/pages/PrintView'));
const ReportView = lazy(() => import('@/pages/ReportView'));
const FileManager = lazy(() => import('@/components/views/FileManager'));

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
 * CalendarView and KanbanView (src/components/views/) are intentionally not routed here — both
 * take per-doctype config (fieldToGroup, statuses) that doesn't have a source yet; wiring them
 * with guessed defaults would ship a wrong view rather than no view. That's Wave 4D's job
 * (alternate views), once SmartList has a real view-switcher to drive them from.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <HomeRedirect /> },
  { path: '/workspace/:workspaceName', element: withSuspense(<WorkspaceView />) },
  { path: '/doctype/:doctype', element: withSuspense(<SmartList />) },
  { path: '/doctype/:doctype/print/:name', element: withSuspense(<PrintView />) },
  { path: '/doctype/:doctype/:name', element: withSuspense(<SmartForm />) },
  { path: '/reports/:reportName', element: withSuspense(<ReportView />) },
  { path: '/files', element: withSuspense(<FileManager />) },
  // ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE
  { path: '*', element: <NotFound /> },
];
