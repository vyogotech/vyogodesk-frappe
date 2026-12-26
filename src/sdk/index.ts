/**
 * `vyogodesk-frappe/sdk` — the extension-author SDK surface.
 *
 * Extensions declare their integration via `defineExtension({ name, apiVersion, setup })`
 * and receive an `ExtensionHost` instance, typed registry interfaces, auth/client helpers,
 * and TanStack Query hooks without coupling to internal app modules.
 */

import type { ExtensionHost } from '../core/registry/ExtensionHost';

export type { ExtensionHost } from '../core/registry/ExtensionHost';
export type {
  AiAssistantMode,
  ShellAuthConfig,
  ShellBrand,
  ShellConfig,
  ShellDensity,
  ShellFormWizardConfig,
  ShellTheme,
  ShellUserMenuItem,
} from '../core/registry/ShellRegistry';
export type { LoginOptions, SocialLoginProvider } from '../lib/api/loginOptions';

// Registry & core types
export type { IndicatorColor, StatusTone } from '../lib/indicator';
export type { DefaultViewMode } from '../core/registry/DocTypeRegistry';
export type {
  NavItem,
  NavSlot,
  NavPaneComponent,
  NavPaneProps,
} from '../core/registry/NavRegistry';
export type { ExtensionRoute } from '../core/registry/RouteRegistry';
export type { ReportComponent, ReportOverrideProps } from '../core/registry/ReportRegistry';
export type {
  BuiltInPageId,
  PageComponent,
  PageOverrideProps,
} from '../core/registry/PageRegistry';
export type {
  FormButton,
  FormSlotName,
  FormWizardConfig,
  FormWizardMode,
  FormWizardStep,
} from '../core/registry/FormRegistry';
export type {
  ApprovalAction,
  ApprovalSource,
  DocTypeApprovalActionRule,
  DocTypeApprovalRule,
  PendingApprovalItem,
} from '../core/registry/ApprovalRegistry';
export type { ListBulkAction, ListRowAction } from '../core/registry/ListRegistry';
export type { ListFilter } from '../controllers/ListController';
export {
  docTypeMetaToZod,
  zodIssuesToFieldErrors,
  type DocTypeMetaToZodOptions,
  type DocTypeZodMode,
} from '../lib/frappe/metaToZod';
export {
  generateLocalDocName,
  requiresPromptName,
  getAutonameField,
  createPromptNameField,
  validateDocumentName,
  prepareDocForSave,
  buildInitialNamePrefill,
} from '../lib/frappe/naming';
export {
  resolveKanbanConfig,
  resolveCalendarConfig,
  resolveGanttConfig,
  getFilterableFields,
  getPrimaryDateFilterField,
  type ListViewMode,
  type KanbanConfig,
  type KanbanColumnConfig,
  type SavedKanbanBoard,
  type CalendarConfig,
  type CalendarDateFieldOption,
  type SavedCalendarView,
  type GanttConfig,
} from '../lib/views/viewConfig';
export {
  GanttChart,
  GanttCommandSchema,
  GanttCommandBatchSchema,
  applyGanttCommands,
  createGanttState,
  computeCriticalPath,
  buildGanttAiSnapshot,
  type GanttAiSnapshot,
  type GanttChartProps,
  type GanttCommand,
  type GanttCriticalPathResult,
  type GanttDataAdapter,
  type GanttDependency,
  type GanttDependencyType,
  type GanttState,
  type GanttTask,
  type GanttZoom,
} from '../components/ui/gantt';
export {
  GanttView,
  type GanttViewProps,
} from '../components/views/GanttView';
export {
  createFrappeDocTypeGanttAdapter,
  type FrappeDocTypeGanttAdapterOptions,
} from '../lib/views/frappeGanttAdapter';
export {
  EditableGrid,
  GridCommandSchema,
  GridCommandBatchSchema,
  applyGridCommands,
  createGridState,
  buildGridAiSnapshot,
  type EditableGridProps,
  type EditableGridState,
  type GridAiSnapshot,
  type GridColumnDef,
  type GridColumnType,
  type GridCommand,
  type GridDataAdapter,
  type GridRowData,
} from '../components/ui/editable-grid';
export {
  SheetView,
  type SheetViewProps,
} from '../components/views/SheetView';
export {
  createFrappeDocTypeGridAdapter,
  deriveGridColumnsFromMeta,
  docFieldToGridColumn,
  type FrappeDocTypeGridAdapterOptions,
} from '../lib/views/frappeGridAdapter';
export type { Command } from '../core/registry/CommandRegistry';
export {
  AiRegistry,
  DEFAULT_AI_MODELS,
  type A2uiActionHandler,
  type AIAttachment,
  type AIChatHistoryTurn,
  type AIChatPromptContext,
  type AIChatResponse,
  type AIChatTransport,
  type AIModelOption,
  type AIPageContext,
  type AISessionSummary,
} from '../core/registry/AiRegistry';
export {
  FRAPPE_A2UI_CATALOG_ID,
  BASIC_A2UI_V1_CATALOG_ID,
  BASIC_A2UI_V09_CATALOG_ID,
  buildDocDraftA2uiMessages,
  parseA2uiJsonl,
  isA2uiMessage,
  adaptContentBlockToA2ui,
  adaptFrappeSseEventToA2ui,
  parsePageContextFromRoute,
  createFrappeAiSseTransport,
  type FrappeSseEvent,
  type FrappeAiSseTransportOptions,
  type KeyValueDisplayItem,
} from '../lib/ai/a2uiAdapters';
export {
  createFrappeAiRealtimeTransport,
  autoConnectFrappeAiTransport,
  type FrappeAiRealtimeTransportOptions,
  type RealtimeSocketLike,
} from '../lib/ai/frappeAiTransport';
export type {
  ClientScriptHooks,
  DocField,
  DocTypeComponents,
  DocTypeMeta,
  Document,
  FieldRenderer,
  FormController,
  FrappeFieldType,
  GetListArgs,
} from '../core/types';

// Runtime, auth, and API clients
export { useAuth } from '../contexts/AuthContext';
export {
  parseLoggedUserResponse,
  resolveUserAvatarUrl,
  type LoggedUserSession,
} from '../lib/api/userSession';
export { useShellConfig } from '../hooks/useShellConfig';
export {
  getFrappeClient,
  createFrappeClient,
  type FrappeClient,
} from '../lib/api/client';
export {
  getRuntimeConfig,
  loadRuntimeConfig,
  type RuntimeConfig,
} from '../lib/api/config';

// TanStack Query hooks & keys
export {
  useSession,
  useSystemSettings,
  useMeta,
  useDoc,
  useList,
  useLinkSearch,
} from '../lib/query/queries';
export { useSaveDoc, useDeleteDoc } from '../lib/query/mutations';
export { qk } from '../lib/query/keys';

export interface DefinedExtension {
  name: string;
  /** Checked against the host's supported major version — a mismatch fails loudly, named and
   *  attributed, instead of a white screen three routes later. */
  apiVersion: string;
  setup: (host: ExtensionHost) => void | Promise<void>;
}

/** Identity helper providing full TypeScript inference for extension definitions. */
export function defineExtension(ext: DefinedExtension): DefinedExtension {
  return ext;
}
