import React, { Suspense, lazy, type ReactNode } from 'react';
import { DocTypeRegistry } from '../core/registry/DocTypeRegistry';
import { RouteRegistry } from '../core/registry/RouteRegistry';
import DataImportForm from '../views/forms/DataImportForm';

const LazyBankingView = lazy(() => import('../components/views/BankingView'));
const LazySystemHealthReportView = lazy(
  () => import('../components/views/SystemHealthReportView')
);

function withOverrideSuspense(element: ReactNode): React.ReactElement {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-16">
          <div className="h-6 w-6 animate-spin rounded-full border-b-2 border-primary" />
        </div>
      }
    >
      {element}
    </Suspense>
  );
}

/**
 * Built-in Form override wrapper for `System Health Report` (registered in `DocTypeRegistry`
 * so downstream extensions can override it via `host.doctypes.registerForm`).
 */
const SystemHealthReportFormOverride: React.FC<{
  doctype: string;
  name?: string;
  onClose?: () => void;
}> = ({ onClose }) => withOverrideSuspense(<LazySystemHealthReportView onClose={onClose} />);

/**
 * Built-in Form override wrapper for `Bank Reconciliation Tool` (registered in `DocTypeRegistry`
 * so opening `/doctype/Bank Reconciliation Tool` renders `BankingView` and remains overridable
 * via `host.doctypes.registerForm('Bank Reconciliation Tool', ...)`).
 */
const BankReconciliationToolFormOverride: React.FC<{
  doctype: string;
  name?: string;
  onClose?: () => void;
}> = () => withOverrideSuspense(<LazyBankingView />);

/**
 * Registers built-in DocType component overrides using the exact same `DocTypeRegistry`
 * mechanism exposed to extensions (`host.doctypes.registerForm`).
 *
 * Runs at boot (`initializeFramework`) BEFORE bundled and runtime extensions install, so
 * any extension can cleanly replace a built-in override without editing core files.
 */
export function registerBuiltInDocTypeOverrides(): void {
  DocTypeRegistry.register('Data Import', { Form: DataImportForm });
  DocTypeRegistry.register('System Health Report', { Form: SystemHealthReportFormOverride });
  DocTypeRegistry.register('Bank Reconciliation Tool', {
    Form: BankReconciliationToolFormOverride,
  });
}

/**
 * Registers built-in application routes (such as ERPNext's `/banking` workspace) via
 * `RouteRegistry` instead of hardcoding them in `src/routes.tsx`.
 *
 * Because `RouteRegistry.add` replaces duplicate paths and runs before extensions install,
 * any downstream extension calling `host.routes.add({ path: '/banking', ... })` overrides
 * the built-in Banking workspace seamlessly, and `NavLinkRow` automatically routes matching
 * sidebar URL links internally.
 */
export function registerBuiltInRoutes(): void {
  RouteRegistry.add({
    path: '/banking',
    element: withOverrideSuspense(<LazyBankingView />),
  });
  RouteRegistry.add({
    path: '/banking/*',
    element: withOverrideSuspense(<LazyBankingView />),
  });
}
