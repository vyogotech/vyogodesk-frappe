/**
 * `vyogodesk-frappe/ui` — reusable SMVC views and shared UI primitives for extensions
 * and custom DocType views.
 */

// SMVC & application views
export { SmartList, type SmartListProps } from './views/lists';
export {
  SmartForm,
  type SmartFormProps,
  QuickEntryDialog,
  type QuickEntryDialogProps,
  FormWizard,
  type FormWizardProps,
  UserProfileForm,
  type UserProfileFormProps,
  type UserProfileTab,
} from './views/forms';
export { SingleDocType } from './views/single/SingleDocType';
export { CalendarView, type CalendarViewProps } from './components/views/CalendarView';
export { KanbanView, type KanbanViewProps } from './components/views/KanbanView';
export { SheetView, type SheetViewProps } from './components/views/SheetView';
export { GanttView, type GanttViewProps } from './components/views/GanttView';
export {
  GanttChart,
  GanttCommandSchema,
  GanttCommandBatchSchema,
  applyGanttCommands,
  createGanttState,
  computeCriticalPath,
  buildGanttAiSnapshot,
  recalculateWbsRollups,
  computeBaselineVarianceDays,
  computeTaskDurationDays,
  type GanttAiSnapshot,
  type GanttAiTaskDiff,
  type GanttChartProps,
  type GanttCommand,
  type GanttCriticalPathResult,
  type GanttDataAdapter,
  type GanttDependency,
  type GanttDependencyType,
  type GanttHistorySnapshot,
  type GanttSavePayload,
  type GanttState,
  type GanttTask,
  type GanttValidationIssue,
  type GanttZoom,
} from './components/ui/gantt';
export {
  createFrappeDocTypeGanttAdapter,
  type FrappeDocTypeGanttAdapterOptions,
} from './lib/views/frappeGanttAdapter';
export {
  resolveGanttConfig,
  type GanttConfig,
} from './lib/views/viewConfig';
export {
  EditableGrid,
  GridCommandSchema,
  GridCommandBatchSchema,
  applyGridCommands,
  createGridState,
  buildGridAiSnapshot,
  pasteTsvIntoGrid,
  fillDownGridSelection,
  evaluateFormulaExpression,
  recalculateGridRows,
  computeColumnSummary,
  serializeRangeToTsv,
  parseTsvToMatrix,
  coerceCellInput,
  type EditableGridProps,
  type EditableGridState,
  type GridAiCellDiff,
  type GridAiRowDiff,
  type GridAiSnapshot,
  type GridCellCoord,
  type GridColumnDef,
  type GridColumnType,
  type GridCommand,
  type GridDataAdapter,
  type GridHistorySnapshot,
  type GridLinkOption,
  type GridRowData,
  type GridSavePayload,
  type GridSelectionRange,
  type GridSummaryType,
  type GridValidationIssue,
} from './components/ui/editable-grid';
export {
  createFrappeDocTypeGridAdapter,
  deriveGridColumnsFromMeta,
  docFieldToGridColumn,
  type FrappeDocTypeGridAdapterOptions,
} from './lib/views/frappeGridAdapter';
export { PrintPreview } from './components/print/PrintPreview';
export {
  DocumentAttachments,
  type DocumentAttachmentsProps,
} from './components/docinfo/DocumentAttachments';
export {
  DocInfoSidebar,
  type DocInfoSidebarProps,
  type DocInfoSidebarTab,
} from './components/docinfo/DocInfoSidebar';
export { ReportRunner } from './components/reports/ReportRunner';
export { WorkspaceDashboard } from './components/WorkspaceDashboard';
export { DashboardView, type DashboardViewProps } from './components/views/DashboardView';
export { BankingView, type BankingViewProps } from './components/views/BankingView';
export {
  SystemHealthReportView,
  type SystemHealthReportViewProps,
} from './components/views/SystemHealthReportView';
export { ExtensionErrorBoundary } from './core/registry/ExtensionErrorBoundary';
export { AIChatBar, type AIChatBarProps } from './components/AIChatBar';
export {
  AiPromptComposer,
  type AiPromptComposerProps,
} from './components/ai/AiPromptComposer';
export {
  A2uiSurfaceRenderer,
  type A2uiSurfaceRendererProps,
} from './components/ai/A2uiSurfaceRenderer';

// Token-driven status badges (see docs/theming.md)
export { StatusBadge, type StatusBadgeProps } from './components/StatusBadge';
export {
  indicatorClasses,
  toneClasses,
  docstatusTone,
  normalizeIndicatorColor,
  INDICATOR_COLORS,
  type IndicatorColor,
  type StatusTone,
} from './lib/indicator';

// Shared shadcn/ui primitives
export { Button } from './components/ui/button';
export {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from './components/ui/card';
export { Badge } from './components/ui/badge';
export { Input } from './components/ui/input';
export { Label } from './components/ui/label';
export { Textarea } from './components/ui/textarea';
export {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from './components/ui/select';
export {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from './components/ui/table';
export { Tabs, TabsList, TabsTrigger, TabsContent } from './components/ui/tabs';
export {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from './components/ui/dialog';
export {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './components/ui/sheet';
export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from './components/ui/dropdown-menu';
export { Calendar, CalendarDayButton } from './components/ui/calendar';
export {
  DatePicker,
  DateTimePicker,
  DateRangePicker,
  parseIsoDate,
  formatIsoDate,
  formatIsoDateTime,
  extractTimePart,
  type DatePickerProps,
  type DateTimePickerProps,
  type DateRangePickerProps,
} from './components/ui/date-picker';
export { Popover, PopoverTrigger, PopoverContent } from './components/ui/popover';
export { Skeleton } from './components/ui/skeleton';
export { Separator } from './components/ui/separator';
export { Switch } from './components/ui/switch';
export { Checkbox } from './components/ui/checkbox';
export { toast, useToast } from './components/ui/use-toast';
