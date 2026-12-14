import React, { Suspense, lazy, type ReactNode } from 'react';
import { DocTypeRegistry } from '../core/registry/DocTypeRegistry';
import { FormRegistry } from '../core/registry/FormRegistry';
import { RouteRegistry } from '../core/registry/RouteRegistry';
import {
  ApprovalRegistry,
  fetchWorkflowActionApprovals,
} from '../core/registry/ApprovalRegistry';
import DataImportForm from '../views/forms/DataImportForm';
import { DocumentAttachments } from '../components/docinfo/DocumentAttachments';
import { DocInfoSidebar } from '../components/docinfo/DocInfoSidebar';

const LazyBankingView = lazy(() => import('../components/views/BankingView'));
const LazySystemHealthReportView = lazy(
  () => import('../components/views/SystemHealthReportView')
);
const LazySystemConsoleView = lazy(
  () => import('../components/views/SystemConsoleView')
);
const LazyUserProfileForm = lazy(
  () => import('../views/forms/user/UserProfileForm')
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
 * Built-in Form override wrapper for `System Console` (registered in `DocTypeRegistry`
 * so opening `/doctype/System Console` renders `SystemConsoleView` and remains overridable
 * via `host.doctypes.registerForm('System Console', ...)`).
 */
const SystemConsoleFormOverride: React.FC<{
  doctype: string;
  name?: string;
  onClose?: () => void;
}> = ({ onClose }) => withOverrideSuspense(<LazySystemConsoleView onClose={onClose} />);

/**
 * Built-in Form override wrapper for `User` (registered in `DocTypeRegistry` so opening
 * `/doctype/User/:name` or "My Profile" renders `UserProfileForm` while remaining overridable
 * via `host.doctypes.registerForm('User', ...)`).
 */
const UserProfileFormOverride: React.FC<{
  doctype: string;
  name?: string;
  onClose?: () => void;
}> = ({ doctype, name, onClose }) =>
  withOverrideSuspense(<LazyUserProfileForm doctype={doctype} name={name} onClose={onClose} />);

/**
 * Registers built-in DocType component overrides using the exact same `DocTypeRegistry`
 * mechanism exposed to extensions (`host.doctypes.registerForm`).
 *
 * Runs at boot (`initializeFramework`) BEFORE bundled and runtime extensions install, so
 * any extension can cleanly replace a built-in override without editing core files.
 */
export function registerBuiltInDocTypeOverrides(): void {
  DocTypeRegistry.register('Data Import', { Form: DataImportForm });
  DocTypeRegistry.register('User', { Form: UserProfileFormOverride });
  DocTypeRegistry.register('System Health Report', { Form: SystemHealthReportFormOverride });
  DocTypeRegistry.register('System Console', { Form: SystemConsoleFormOverride });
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

/**
 * Registers built-in document form components (`DocumentAttachments` and `DocInfoSidebar`)
 * through `FormRegistry` using the same layered override mechanism exposed to extensions
 * (`host.forms.registerAttachments`, `host.forms.registerAttachmentsFor`,
 * `host.forms.registerSidebar`, `host.forms.registerSidebarFor`).
 *
 * Resolution follows most-specific-first precedence:
 *   per-DocType override -> global extension override -> built-in default.
 */
export function registerBuiltInFormComponents(): void {
  FormRegistry.registerAttachments(DocumentAttachments, 'builtin');
  FormRegistry.registerSidebar(DocInfoSidebar, 'builtin');
}

/**
 * Registers built-in Personal Dashboard approval sources via `ApprovalRegistry`:
 *  - Core `Workflow Action` (`priority: 0`, runs on every Frappe bench)
 *  - App-gated `app: 'hrms'` rules (`Leave Application`, `Expense Claim`, `Shift Request`)
 *    which are skipped with zero API calls when `hrms` is not installed.
 *
 * Downstream extensions can override or add DocTypes via `host.approvals.registerDocType`
 * or `host.approvals.registerSource`.
 */
export function registerBuiltInApprovalSources(): void {
  ApprovalRegistry.registerSource({
    id: 'workflow-action',
    priority: 0,
    fetch: ({ limit }) => fetchWorkflowActionApprovals(limit),
  });

  ApprovalRegistry.registerDocType({
    id: 'hrms-leave-application',
    doctype: 'Leave Application',
    app: 'hrms',
    priority: 10,
    approverField: 'leave_approver',
    pendingFilters: [
      ['docstatus', '=', 0],
      ['status', '=', 'Open'],
    ],
    titleField: 'employee_name',
    subtitleField: 'leave_type',
    statusField: 'status',
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        setFields: { status: 'Approved' },
        submit: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        destructive: true,
        setFields: { status: 'Rejected' },
        submit: true,
      },
    ],
  });

  ApprovalRegistry.registerDocType({
    id: 'hrms-expense-claim',
    doctype: 'Expense Claim',
    app: 'hrms',
    priority: 10,
    approverField: 'expense_approver',
    pendingFilters: [
      ['docstatus', '=', 0],
      ['approval_status', '=', 'Draft'],
    ],
    titleField: 'employee_name',
    subtitleField: 'total_claimed_amount',
    statusField: 'approval_status',
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        setFields: { approval_status: 'Approved' },
        submit: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        destructive: true,
        setFields: { approval_status: 'Rejected' },
        submit: true,
      },
    ],
  });

  ApprovalRegistry.registerDocType({
    id: 'hrms-shift-request',
    doctype: 'Shift Request',
    app: 'hrms',
    priority: 10,
    approverField: 'approver',
    pendingFilters: [
      ['docstatus', '=', 0],
      ['status', '=', 'Draft'],
    ],
    titleField: 'employee_name',
    subtitleField: 'shift_type',
    statusField: 'status',
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        setFields: { status: 'Approved' },
        submit: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        destructive: true,
        setFields: { status: 'Rejected' },
        submit: true,
      },
    ],
  });
}
