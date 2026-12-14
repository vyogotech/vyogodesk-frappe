// ExtensionHost (1C) — the single object every extension's setup(host) receives. Everything
// arrives through this; the extension imports nothing at runtime (no duplicate React, no version
// skew — this is why module federation's shared-scope machinery isn't needed here, see A9/3C).

import type { ComponentType, ReactNode } from 'react';
import type { ReactCatalogComponent } from '@a2ui/react';
import type { ClientScriptHooks, DocTypeComponents, FieldRenderer, FrappeFieldType } from '../types';
import { DocTypeRegistry, type DefaultViewMode } from './DocTypeRegistry';
import { FieldRegistry } from './FieldRegistry';
import { NavRegistry, type NavItem, type NavSlot, type NavPaneComponent } from './NavRegistry';
import {
  PageRegistry,
  type BuiltInPageId,
  type PageComponent,
} from './PageRegistry';
import { ReportRegistry, type ReportComponent } from './ReportRegistry';
import { RouteRegistry, type ExtensionRoute } from './RouteRegistry';
import {
  FormRegistry,
  type FormAttachmentsComponent,
  type FormButton,
  type FormSidebarComponent,
  type FormSlotName,
  type FormWizardConfig,
} from './FormRegistry';
import { ListRegistry, type ListBulkAction, type ListRowAction } from './ListRegistry';
import { CommandRegistry, type Command } from './CommandRegistry';
import { WidgetRegistry } from './WidgetRegistry';
import { registerClientScript } from './ScriptRegistry';
import { ShellRegistry, type ShellConfig } from './ShellRegistry';
import { AiRegistry, type A2uiActionHandler, type AIChatTransport, type AIModelOption } from './AiRegistry';
import {
  ApprovalRegistry,
  type ApprovalSource,
  type DocTypeApprovalRule,
} from './ApprovalRegistry';

export interface ExtensionHost {
  doctypes: {
    registerForm: (doctype: string, component: DocTypeComponents['Form']) => void;
    registerList: (doctype: string, component: DocTypeComponents['List']) => void;
    registerPrint: (doctype: string, component: DocTypeComponents['Print']) => void;
    setDefaultView: (doctype: string, mode: DefaultViewMode) => () => void;
  };
  fields: {
    register: <T = unknown>(fieldType: FrappeFieldType | string, renderer: FieldRenderer<T>) => void;
    registerOverride: <T = unknown>(doctype: string, fieldname: string, renderer: FieldRenderer<T>) => void;
  };
  /** Navigation. `addItem` injects a link; the rest replace or augment the panes themselves.
   *  Overrides resolve most-specific-first: panelFor(workspace) -> panel -> the built-in. */
  nav: {
    addItem: (item: NavItem) => () => void;
    addSlot: (slot: NavSlot, node: ReactNode) => () => void;
    registerRail: (component: NavPaneComponent) => () => void;
    registerPanel: (component: NavPaneComponent) => () => void;
    registerPanelFor: (workspace: string, component: NavPaneComponent) => () => void;
  };
  routes: { add: (route: ExtensionRoute) => () => void };
  /** Report overrides for `/reports/:reportName` (most-specific-first: reportName -> default -> built-in ReportRunner). */
  reports: {
    register: (reportName: string, component: ReportComponent) => () => void;
    registerDefault: (component: ReportComponent) => () => void;
  };
  /** Page-level overrides for named Frappe Pages (`/page/:pageName`) and built-in Desk pages. */
  pages: {
    register: (pageName: string, component: PageComponent) => () => void;
    registerDefault: (component: PageComponent) => () => void;
    registerBuiltIn: (pageId: BuiltInPageId, component: PageComponent) => () => void;
  };
  forms: {
    addButton: (doctype: string, button: FormButton) => () => void;
    addSlot: (doctype: string, slot: FormSlotName, content: ReactNode) => () => void;
    registerAttachments: (component: FormAttachmentsComponent) => () => void;
    registerAttachmentsFor: (doctype: string, component: FormAttachmentsComponent) => () => void;
    registerSidebar: (component: FormSidebarComponent) => () => void;
    registerSidebarFor: (doctype: string, component: FormSidebarComponent) => () => void;
    /** Allowlist of visible fieldnames for a DocType form (mandatory fields are always preserved). */
    setVisibleFields: (doctype: string, fields: readonly string[]) => () => void;
    /** Configure multi-step wizard layout for a DocType form. */
    configureWizard: (doctype: string, config: FormWizardConfig) => () => void;
  };
  lists: {
    addBulkAction: (doctype: string, action: ListBulkAction) => () => void;
    addRowAction: (doctype: string, action: ListRowAction) => () => void;
    /** Allowlist (and column order) for a DocType list view. */
    setVisibleColumns: (doctype: string, columns: readonly string[]) => () => void;
  };
  commands: { add: (command: Command) => () => void };
  widgets: { register: <P>(type: string, component: ComponentType<P>) => void };
  scripts: { on: (doctype: string, hooks: ClientScriptHooks) => () => void };
  shell: { configure: (patch: Partial<ShellConfig>) => void };
  /** A2UI generative UI assistant extensibility: custom catalog components, models, transports, and action listeners. */
  ai: {
    registerComponent: (component: ReactCatalogComponent) => () => void;
    setTransport: (transport: AIChatTransport | null) => () => void;
    setModels: (models: readonly AIModelOption[] | null) => () => void;
    onAction: (handler: A2uiActionHandler) => () => void;
  };
  /** Personal Dashboard approval sources & declarative approver rules. */
  approvals: {
    registerSource: (source: ApprovalSource) => () => void;
    registerDocType: (rule: DocTypeApprovalRule) => () => void;
  };
}

export interface ExtensionHostOptions {
  /** Only bundled extensions (`allowShell: true`) may configure the app shell. */
  allowShell?: boolean;
}

/** @param extensionName attributed to any component this extension registers, so a render-time
 *  crash names the culprit rather than blanking a pane anonymously. */
export function createExtensionHost(
  extensionName?: string,
  options?: ExtensionHostOptions
): ExtensionHost {
  const allowShell = options?.allowShell === true;

  return {
    doctypes: {
      registerForm: (doctype, component) => DocTypeRegistry.register(doctype, { Form: component }),
      registerList: (doctype, component) => DocTypeRegistry.register(doctype, { List: component }),
      registerPrint: (doctype, component) => DocTypeRegistry.register(doctype, { Print: component }),
      setDefaultView: (doctype, mode) => DocTypeRegistry.setDefaultView(doctype, mode),
    },
    fields: {
      register: (fieldType, renderer) => FieldRegistry.register(fieldType, renderer),
      registerOverride: (doctype, fieldname, renderer) => FieldRegistry.registerOverride(doctype, fieldname, renderer),
    },
    // The extension's name rides along on component/slot registrations so a crash can be
    // attributed to it by ExtensionErrorBoundary instead of surfacing as an anonymous blank pane.
    nav: {
      addItem: (item) => NavRegistry.addItem(item),
      addSlot: (slot, node) => NavRegistry.addSlot(slot, node, extensionName),
      registerRail: (component) => NavRegistry.registerRail(component, extensionName),
      registerPanel: (component) => NavRegistry.registerPanel(component, extensionName),
      registerPanelFor: (workspace, component) =>
        NavRegistry.registerPanelFor(workspace, component, extensionName),
    },
    routes: { add: (route) => RouteRegistry.add(route, extensionName) },
    reports: {
      register: (reportName, component) =>
        ReportRegistry.register(reportName, component, extensionName),
      registerDefault: (component) => ReportRegistry.registerDefault(component, extensionName),
    },
    pages: {
      register: (pageName, component) => PageRegistry.register(pageName, component, extensionName),
      registerDefault: (component) => PageRegistry.registerDefault(component, extensionName),
      registerBuiltIn: (pageId, component) =>
        PageRegistry.registerBuiltIn(pageId, component, extensionName),
    },
    forms: {
      addButton: (doctype, button) => FormRegistry.addButton(doctype, button),
      addSlot: (doctype, slot, content) => FormRegistry.addSlot(doctype, slot, content),
      registerAttachments: (component) => FormRegistry.registerAttachments(component, extensionName),
      registerAttachmentsFor: (doctype, component) =>
        FormRegistry.registerAttachmentsFor(doctype, component, extensionName),
      registerSidebar: (component) => FormRegistry.registerSidebar(component, extensionName),
      registerSidebarFor: (doctype, component) =>
        FormRegistry.registerSidebarFor(doctype, component, extensionName),
      setVisibleFields: (doctype, fields) => FormRegistry.setVisibleFields(doctype, fields),
      configureWizard: (doctype, config) => FormRegistry.configureWizard(doctype, config),
    },
    lists: {
      addBulkAction: (doctype, action) => ListRegistry.addBulkAction(doctype, action),
      addRowAction: (doctype, action) => ListRegistry.addRowAction(doctype, action),
      setVisibleColumns: (doctype, columns) => ListRegistry.setVisibleColumns(doctype, columns),
    },
    commands: { add: (command) => CommandRegistry.add(command) },
    widgets: { register: (type, component) => WidgetRegistry.register(type, component) },
    scripts: { on: (doctype, hooks) => registerClientScript({ doctype, hooks }) },
    shell: {
      configure: (patch) => {
        if (!allowShell) {
          console.warn(
            `[ExtensionHost] Ignoring shell.configure() from runtime extension "${extensionName ?? 'unknown'}" — only bundled extensions may configure the app shell.`
          );
          return;
        }
        ShellRegistry.configure(patch);
      },
    },
    ai: {
      registerComponent: (component) => AiRegistry.registerComponent(component),
      setTransport: (transport) => AiRegistry.setTransport(transport),
      setModels: (models) => AiRegistry.setModels(models),
      onAction: (handler) => AiRegistry.onAction(handler),
    },
    approvals: {
      registerSource: (source) => ApprovalRegistry.registerSource(source),
      registerDocType: (rule) => ApprovalRegistry.registerDocType(rule),
    },
  };
}
