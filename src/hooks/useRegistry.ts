import { useCallback, useSyncExternalStore } from 'react';
import type { ComponentType, ReactNode } from 'react';
import type { DocTypeComponents } from '../core/types';
import { RouteRegistry, type ExtensionRoute } from '../core/registry/RouteRegistry';
import {
  ReportRegistry,
  type RegisteredReportComponent,
} from '../core/registry/ReportRegistry';
import {
  PageRegistry,
  type BuiltInPageId,
  type RegisteredPageComponent,
} from '../core/registry/PageRegistry';
import { DocTypeRegistry, type DefaultViewMode } from '../core/registry/DocTypeRegistry';
import {
  FormRegistry,
  type FormAttachmentsProps,
  type FormButton,
  type FormSidebarProps,
  type FormSlotName,
  type FormWizardConfig,
  type RegisteredFormComponent,
} from '../core/registry/FormRegistry';
import {
  ShellRegistry,
  type ShellFormWizardConfig,
} from '../core/registry/ShellRegistry';
import {
  ListRegistry,
  type ListBulkAction,
  type ListRowAction,
  type ListToolbarButton,
} from '../core/registry/ListRegistry';
import { CommandRegistry, type Command } from '../core/registry/CommandRegistry';
import { WidgetRegistry } from '../core/registry/WidgetRegistry';

/** Reactive snapshot of extension-contributed routes. */
export function useExtensionRoutes(): readonly ExtensionRoute[] {
  return useSyncExternalStore(
    RouteRegistry.subscribe,
    RouteRegistry.getSnapshot,
    RouteRegistry.getSnapshot
  );
}

/** Reactive custom Form component for a DocType, or undefined. */
export function useDocTypeForm(doctype?: string): DocTypeComponents['Form'] | undefined {
  const getSnapshot = useCallback(
    () => (doctype ? DocTypeRegistry.getForm(doctype) : undefined),
    [doctype]
  );
  return useSyncExternalStore(DocTypeRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive custom List component for a DocType, or undefined. */
export function useDocTypeList(doctype?: string): DocTypeComponents['List'] | undefined {
  const getSnapshot = useCallback(
    () => (doctype ? DocTypeRegistry.getList(doctype) : undefined),
    [doctype]
  );
  return useSyncExternalStore(DocTypeRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive custom Print component for a DocType, or undefined. */
export function useDocTypePrint(doctype?: string): DocTypeComponents['Print'] | undefined {
  const getSnapshot = useCallback(
    () => (doctype ? DocTypeRegistry.getPrint(doctype) : undefined),
    [doctype]
  );
  return useSyncExternalStore(DocTypeRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive default view mode ('default' | 'readonly' | 'hidden') for a DocType. */
export function useDocTypeDefaultView(doctype?: string): DefaultViewMode {
  const getSnapshot = useCallback(
    () => (doctype ? DocTypeRegistry.getDefaultView(doctype) : 'default'),
    [doctype]
  );
  return useSyncExternalStore(DocTypeRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive extension-contributed toolbar buttons for a DocType form. */
export function useFormButtons(doctype: string): readonly FormButton[] {
  const getSnapshot = useCallback(() => FormRegistry.getButtons(doctype), [doctype]);
  return useSyncExternalStore(FormRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive extension-contributed slot nodes for a DocType form slot. */
export function useFormSlot(doctype: string, slot: FormSlotName): readonly ReactNode[] {
  const getSnapshot = useCallback(() => FormRegistry.getSlotContent(doctype, slot), [doctype, slot]);
  return useSyncExternalStore(FormRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive Attachments panel component (layered: per-DocType -> global -> null). */
export function useFormAttachmentsComponent(
  doctype: string
): RegisteredFormComponent<FormAttachmentsProps> | null {
  const getSnapshot = useCallback(
    () => FormRegistry.getAttachmentsComponent(doctype),
    [doctype]
  );
  return useSyncExternalStore(FormRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive Activity & Attachments sidebar component (layered: per-DocType -> global -> null). */
export function useFormSidebarComponent(
  doctype: string
): RegisteredFormComponent<FormSidebarProps> | null {
  const getSnapshot = useCallback(() => FormRegistry.getSidebarComponent(doctype), [doctype]);
  return useSyncExternalStore(FormRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive client-configured field allowlist for a DocType form, or null. */
export function useFormVisibleFields(doctype: string): readonly string[] | null {
  const getSnapshot = useCallback(() => FormRegistry.getVisibleFields(doctype), [doctype]);
  return useSyncExternalStore(FormRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive per-DocType wizard config, or null. */
export function useFormWizardConfig(doctype: string): FormWizardConfig | null {
  const getSnapshot = useCallback(() => FormRegistry.getWizardConfig(doctype), [doctype]);
  return useSyncExternalStore(FormRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive app-wide shell form-wizard default settings, or undefined. */
export function useShellFormWizardConfig(): ShellFormWizardConfig | undefined {
  const getSnapshot = useCallback(() => ShellRegistry.getConfig().formWizard, []);
  return useSyncExternalStore(ShellRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive client-configured column allowlist for a DocType list, or null. */
export function useListVisibleColumns(doctype: string): readonly string[] | null {
  const getSnapshot = useCallback(() => ListRegistry.getVisibleColumns(doctype), [doctype]);
  return useSyncExternalStore(ListRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive extension-contributed bulk actions for a DocType list. */
export function useListBulkActions(doctype: string): readonly ListBulkAction[] {
  const getSnapshot = useCallback(() => ListRegistry.getBulkActions(doctype), [doctype]);
  return useSyncExternalStore(ListRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive extension-contributed row actions for a DocType list. */
export function useListRowActions(doctype: string): readonly ListRowAction[] {
  const getSnapshot = useCallback(() => ListRegistry.getRowActions(doctype), [doctype]);
  return useSyncExternalStore(ListRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive Client-Script / extension toolbar buttons for a DocType list. */
export function useListToolbarButtons(doctype: string): readonly ListToolbarButton[] {
  const getSnapshot = useCallback(() => ListRegistry.getToolbarButtons(doctype), [doctype]);
  return useSyncExternalStore(ListRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive snapshot of extension-contributed command palette entries. */
export function useExtensionCommands(): readonly Command[] {
  return useSyncExternalStore(
    CommandRegistry.subscribe,
    CommandRegistry.getSnapshot,
    CommandRegistry.getSnapshot
  );
}

/** Reactive custom workspace widget component for `type`, or undefined. */
export function useCustomWidget(type: string): ComponentType<never> | undefined {
  const getSnapshot = useCallback(() => WidgetRegistry.get(type), [type]);
  return useSyncExternalStore(WidgetRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive report override for `/reports/:reportName` (per-report -> default -> null). */
export function useReportOverride(reportName?: string): RegisteredReportComponent | null {
  const getSnapshot = useCallback(
    () => (reportName ? ReportRegistry.get(reportName) : null),
    [reportName]
  );
  return useSyncExternalStore(ReportRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive named Frappe Page override for `/page/:pageName` (per-page -> default -> null). */
export function usePageOverride(pageName?: string): RegisteredPageComponent | null {
  const getSnapshot = useCallback(
    () => (pageName ? PageRegistry.get(pageName) : null),
    [pageName]
  );
  return useSyncExternalStore(PageRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive built-in page override for a core app view, or null to render the built-in page. */
export function useBuiltInPageOverride(pageId: BuiltInPageId): RegisteredPageComponent | null {
  const getSnapshot = useCallback(() => PageRegistry.getBuiltIn(pageId), [pageId]);
  return useSyncExternalStore(PageRegistry.subscribe, getSnapshot, getSnapshot);
}

/** Reactive version snapshot for PageRegistry (used by nav/workspace link resolvers). */
export function usePageRegistryVersion(): number {
  return useSyncExternalStore(
    PageRegistry.subscribe,
    PageRegistry.getSnapshot,
    PageRegistry.getSnapshot
  );
}
