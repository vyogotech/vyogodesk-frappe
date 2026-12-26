import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useListController, type ListFilter } from '../../hooks/useListController';
import {
    useDocTypeDefaultView,
    useDocTypeList,
    useListBulkActions,
    useListRowActions,
    useListToolbarButtons,
    useListVisibleColumns,
} from '../../hooks/useRegistry';
import { ListRegistry } from '../../core/registry/ListRegistry';
import { loadAndRunListClientScripts, type ListViewClientSettings } from '../../lib/scripts';
import {
    awaitDeskRuntimeIfBooting,
    createDeskListViewProxy,
    ensureDeskRuntimeInstalled,
    evaluateDeskScript,
    getOrCreateFrappeRuntime,
    isDeskRuntimeEnabled,
    setActiveDeskList,
} from '../../lib/deskRuntime';
import { ExtensionErrorBoundary } from '../../core/registry/ExtensionErrorBoundary';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Skeleton } from '../../components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { StatusBadge } from '../../components/StatusBadge';
import { docstatusTone, normalizeIndicatorColor, type StatusTone } from '../../lib/indicator';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '../../components/ui/alert-dialog';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '../../components/ui/sheet';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '../../components/ui/select';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { DatePicker, DateTimePicker, DateRangePicker } from '../../components/ui/date-picker';
import { CalendarView } from '../../components/views/CalendarView';
import { GanttView } from '../../components/views/GanttView';
import { KanbanView } from '../../components/views/KanbanView';
import { SheetView } from '../../components/views/SheetView';
import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    ChartGantt,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    ExternalLink,
    FileText,
    SlidersHorizontal,
    PlusCircle,
    MoreHorizontal,
    Download,
    Upload,
    LayoutList,
    Kanban,
    Calendar,
    Table2,
    Filter,
    RefreshCw,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { formatDate } from '../../lib/format/formatDate';
import { formatNumber } from '../../lib/format/formatNumber';
import { exportList } from '../../lib/export';
import { resolveListColumns, type ListViewSettings } from '../../lib/listColumns';
import {
    getPermissionSession,
    resolveListPermissions,
    type PermissionContext,
} from '../../lib/perm/evaluate';
import { getFrappeClient } from '../../lib/api/client';
import { cn } from '../../lib/utils';
import {
    getFilterableFields,
    getPrimaryDateFilterField,
    type ListViewMode,
} from '../../lib/views/viewConfig';
import type {
    Document,
    DocTypeMeta,
    DocField,
    FrappeFieldType,
    FrappeFilterOperator,
} from '../../core/types';
import SmartForm from '../forms/SmartForm';
import { SingleDocType } from '../single';

export interface SmartListProps {
    /** Optional explicit DocType override; reads `:doctype` route param when omitted. */
    doctype?: string;
    /** Optional initial view mode (e.g. from `/doctype/:doctype/kanban` or `/calendar` routes). */
    initialView?: ListViewMode;
    /** Explicit allowlist (and order) of columns to fetch and render. */
    columns?: readonly string[];
}

/**
 * SmartList - SMVC-based dynamic list component with List, Kanban, and Calendar views
 * sharing server-side filters, date ranges, submittable tabs, and the split-view Sheet.
 */
const SmartList: React.FC<SmartListProps> = ({ doctype: doctypeProp, initialView, columns }) => {
    const { doctype: paramDoctype } = useParams<{ doctype: string }>();
    const doctype = doctypeProp ?? paramDoctype ?? '';
    const navigate = useNavigate();

    const CustomList = useDocTypeList(doctype);
    const defaultView = useDocTypeDefaultView(doctype);

    if (CustomList) {
        return (
            <ExtensionErrorBoundary extensionName={doctype}>
                <CustomList doctype={doctype} />
            </ExtensionErrorBoundary>
        );
    }

    if (defaultView === 'hidden') {
        return (
            <div className="p-6">
                <Card>
                    <CardHeader>
                        <CardTitle>{doctype}</CardTitle>
                        <CardDescription>Not available in default view</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <p className="text-sm text-muted-foreground mb-4">
                            The default list view for {doctype} has been disabled.
                        </p>
                        <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
                            Go Back
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    if (doctype === 'System Health Report') {
        return <SingleDocType doctype={doctype} />;
    }

    return (
        <DefaultList
            key={doctype}
            doctype={doctype}
            readOnly={defaultView === 'readonly'}
            initialView={initialView}
            columns={columns}
        />
    );
};

// ============================================================================
// Constants & Filter Helpers
// ============================================================================

/** Desk-style docstatus label; colour comes from the shared docstatusTone mapping. */
const DOCSTATUS_LABELS: Record<0 | 1 | 2, string> = {
    0: 'Draft',
    1: 'Submitted',
    2: 'Cancelled',
};

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

const RIGHT_ALIGNED_FIELDTYPES = new Set<FrappeFieldType>([
    'Int',
    'Long Int',
    'Float',
    'Currency',
    'Percent',
]);

const DEFAULT_STATUS_TONES: Readonly<Record<string, StatusTone>> = {
    paid: 'success',
    completed: 'success',
    active: 'success',
    enabled: 'success',
    approved: 'success',
    closed: 'neutral',
    submitted: 'info',
    working: 'info',
    'in progress': 'info',
    open: 'warning',
    unpaid: 'warning',
    pending: 'warning',
    'partly paid': 'warning',
    'to bill': 'warning',
    'to deliver and bill': 'warning',
    'to receive and bill': 'warning',
    draft: 'neutral',
    overdue: 'danger',
    cancelled: 'danger',
    rejected: 'danger',
    failed: 'danger',
    error: 'danger',
    expired: 'danger',
    disabled: 'neutral',
};

type DocstatusTab = 'all' | 'drafts' | 'submitted' | 'cancelled';

const DOCSTATUS_TAB_VALUE: Record<Exclude<DocstatusTab, 'all'>, 0 | 1 | 2> = {
    drafts: 0,
    submitted: 1,
    cancelled: 2,
};

const VIEW_MODE_OPTIONS: ReadonlyArray<{
    mode: ListViewMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { mode: 'list', label: 'List', icon: LayoutList },
    { mode: 'kanban', label: 'Kanban', icon: Kanban },
    { mode: 'calendar', label: 'Calendar', icon: Calendar },
    { mode: 'sheet', label: 'Sheet', icon: Table2 },
    { mode: 'gantt', label: 'Gantt', icon: ChartGantt },
];

const NUMERIC_FIELDTYPES = new Set<FrappeFieldType>([
    'Int',
    'Long Int',
    'Float',
    'Currency',
    'Percent',
    'Rating',
    'Duration',
]);

const DATE_FIELDTYPES = new Set<FrappeFieldType>(['Date', 'Datetime']);

const OPERATOR_LABELS: Readonly<Partial<Record<FrappeFilterOperator, string>>> = {
    '=': 'Equals (=)',
    '!=': 'Not equals (!=)',
    like: 'Contains (like)',
    '>': 'Greater than (>)',
    '<': 'Less than (<)',
    '>=': 'Greater or equal (>=)',
    '<=': 'Less or equal (<=)',
    between: 'Between',
};

function getOperatorsForField(field: DocField | undefined): FrappeFilterOperator[] {
    if (!field) return ['=', '!=', 'like', '>', '<', '>=', '<='];
    if (DATE_FIELDTYPES.has(field.fieldtype)) {
        return ['=', '!=', '>', '<', '>=', '<=', 'between'];
    }
    if (field.fieldtype === 'Select') {
        return ['=', '!='];
    }
    if (field.fieldtype === 'Check') {
        return ['='];
    }
    if (NUMERIC_FIELDTYPES.has(field.fieldtype)) {
        return ['=', '!=', '>', '<', '>=', '<='];
    }
    return ['=', '!=', 'like', '>', '<', '>=', '<='];
}

function parseSelectOptions(raw: string | undefined): string[] {
    if (!raw) return [];
    const seen = new Set<string>();
    const options: string[] = [];
    for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        options.push(trimmed);
    }
    return options;
}

function parseViewParam(param: string | null): ListViewMode | null {
    if (
        param === 'list' ||
        param === 'kanban' ||
        param === 'calendar' ||
        param === 'sheet' ||
        param === 'gantt'
    ) {
        return param;
    }
    return null;
}

const DocstatusBadge: React.FC<{ docstatus?: 0 | 1 | 2 }> = ({ docstatus }) => {
    const label = DOCSTATUS_LABELS[docstatus ?? 0];
    return (
        <StatusBadge tone={docstatusTone(docstatus)} className="gap-1.5">
            <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
            <span>{label}</span>
        </StatusBadge>
    );
};

interface SortableColumnHeaderProps {
    label: string;
    fieldname: string;
    activeOrderBy?: string;
    activeOrderDir?: 'asc' | 'desc';
    alignRight?: boolean;
    onSort: (fieldname: string) => void;
}

const SortableColumnHeader: React.FC<SortableColumnHeaderProps> = ({
    label,
    fieldname,
    activeOrderBy,
    activeOrderDir,
    alignRight = false,
    onSort,
}) => {
    const isSorted = activeOrderBy === fieldname;
    const SortIcon = !isSorted ? ArrowUpDown : activeOrderDir === 'asc' ? ArrowUp : ArrowDown;

    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onSort(fieldname)}
            className={cn(
                '-ml-2 h-8 gap-1.5 px-2 text-xs font-medium text-muted-foreground hover:text-foreground',
                alignRight && 'ml-auto -mr-2 flex-row-reverse'
            )}
        >
            <span>{label}</span>
            <SortIcon className={cn('size-3.5 shrink-0', isSorted ? 'text-foreground' : 'opacity-45')} />
        </Button>
    );
};

// ============================================================================
// Filter Popover Subcomponent
// ============================================================================

interface FilterPopoverProps {
    filterableFields: DocField[];
    activeFilterCount: number;
    onApplyFilter: (filter: ListFilter) => void;
}

const FilterPopover: React.FC<FilterPopoverProps> = ({
    filterableFields,
    activeFilterCount,
    onApplyFilter,
}) => {
    const [open, setOpen] = useState(false);
    const [selectedFieldname, setSelectedFieldname] = useState<string>(
        () => filterableFields[0]?.fieldname ?? 'creation'
    );
    const [operator, setOperator] = useState<FrappeFilterOperator>('=');
    const [textValue, setTextValue] = useState('');
    const [rangeValue, setRangeValue] = useState<[string, string] | null>(null);

    useEffect(() => {
        if (
            filterableFields.length > 0 &&
            !filterableFields.some((f) => f.fieldname === selectedFieldname)
        ) {
            const first = filterableFields[0];
            setSelectedFieldname(first.fieldname);
            setOperator('=');
            setTextValue(first.fieldtype === 'Check' ? '1' : '');
            setRangeValue(null);
        }
    }, [filterableFields, selectedFieldname]);

    const selectedField = useMemo(
        () => filterableFields.find((f) => f.fieldname === selectedFieldname) ?? filterableFields[0],
        [filterableFields, selectedFieldname]
    );

    const allowedOperators = useMemo(() => getOperatorsForField(selectedField), [selectedField]);
    const selectOptions = useMemo(
        () => (selectedField?.fieldtype === 'Select' ? parseSelectOptions(selectedField.options) : []),
        [selectedField]
    );

    const handleFieldChange = (nextFieldname: string) => {
        const nextField = filterableFields.find((f) => f.fieldname === nextFieldname);
        const nextAllowed = getOperatorsForField(nextField);
        setSelectedFieldname(nextFieldname);
        if (!nextAllowed.includes(operator)) {
            setOperator(nextAllowed[0] ?? '=');
        }
        setTextValue(nextField?.fieldtype === 'Check' ? '1' : '');
        setRangeValue(null);
    };

    const handleOperatorChange = (nextOp: string) => {
        const typedOp = nextOp as FrappeFilterOperator;
        setOperator(typedOp);
        if (typedOp === 'between') {
            setTextValue('');
        } else {
            setRangeValue(null);
        }
    };

    const isDateField = Boolean(selectedField && DATE_FIELDTYPES.has(selectedField.fieldtype));
    const isNumericField = Boolean(selectedField && NUMERIC_FIELDTYPES.has(selectedField.fieldtype));

    const canApply = useMemo(() => {
        if (!selectedField) return false;
        if (operator === 'between') {
            return Boolean(rangeValue?.[0] && rangeValue?.[1]);
        }
        if (selectedField.fieldtype === 'Check') {
            return textValue === '1' || textValue === '0';
        }
        if (isNumericField) {
            return textValue.trim() !== '' && !Number.isNaN(Number(textValue));
        }
        return textValue.trim().length > 0;
    }, [selectedField, operator, rangeValue, textValue, isNumericField]);

    const handleApply = () => {
        if (!selectedField || !canApply) return;

        let filterValue: unknown;
        if (operator === 'between' && rangeValue) {
            filterValue = rangeValue;
        } else if (selectedField.fieldtype === 'Check') {
            filterValue = Number(textValue);
        } else if (isNumericField) {
            filterValue = Number(textValue);
        } else if (operator === 'like') {
            const trimmed = textValue.trim();
            filterValue = trimmed.includes('%') ? trimmed : `%${trimmed}%`;
        } else {
            filterValue = textValue.trim();
        }

        onApplyFilter({
            fieldname: selectedField.fieldname,
            operator,
            value: filterValue,
        });

        setTextValue(selectedField.fieldtype === 'Check' ? '1' : '');
        setRangeValue(null);
        setOpen(false);
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="h-control gap-1.5 px-3">
                    <Filter className="h-4 w-4 text-muted-foreground" />
                    <span>Filter</span>
                    {activeFilterCount > 0 && (
                        <Badge variant="secondary" className="ml-0.5 h-5 px-1.5 text-[11px]">
                            {activeFilterCount}
                        </Badge>
                    )}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 space-y-3 p-4">
                <div className="space-y-1">
                    <h4 className="text-sm font-medium leading-none">Add Filter</h4>
                    <p className="text-xs text-muted-foreground">
                        Filter records server-side across List, Kanban, and Calendar.
                    </p>
                </div>

                <div className="space-y-2.5">
                    <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Field</Label>
                        <Select value={selectedField?.fieldname ?? ''} onValueChange={handleFieldChange}>
                            <SelectTrigger aria-label="Filter field" className="h-8 text-xs">
                                <SelectValue placeholder="Select field" />
                            </SelectTrigger>
                            <SelectContent>
                                {filterableFields.map((field) => (
                                    <SelectItem key={field.fieldname} value={field.fieldname}>
                                        {field.label?.trim() || field.fieldname}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Operator</Label>
                        <Select value={operator} onValueChange={handleOperatorChange}>
                            <SelectTrigger aria-label="Filter operator" className="h-8 text-xs">
                                <SelectValue placeholder="Select operator" />
                            </SelectTrigger>
                            <SelectContent>
                                {allowedOperators.map((op) => (
                                    <SelectItem key={op} value={op}>
                                        {OPERATOR_LABELS[op] ?? op}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Value</Label>
                        {isDateField && operator === 'between' ? (
                            <DateRangePicker
                                value={rangeValue}
                                onChange={setRangeValue}
                                numberOfMonths={1}
                                placeholder="Pick date range"
                                aria-label="Filter value"
                            />
                        ) : selectedField?.fieldtype === 'Date' ? (
                            <DatePicker
                                value={textValue}
                                onChange={setTextValue}
                                placeholder="Pick a date"
                                aria-label="Filter value"
                            />
                        ) : selectedField?.fieldtype === 'Datetime' ? (
                            <DateTimePicker
                                value={textValue}
                                onChange={setTextValue}
                                placeholder="Pick date & time"
                                aria-label="Filter value"
                            />
                        ) : selectedField?.fieldtype === 'Select' && selectOptions.length > 0 ? (
                            <Select value={textValue} onValueChange={setTextValue}>
                                <SelectTrigger aria-label="Filter value" className="h-8 text-xs">
                                    <SelectValue placeholder="Select value" />
                                </SelectTrigger>
                                <SelectContent>
                                    {selectOptions.map((opt) => (
                                        <SelectItem key={opt} value={opt}>
                                            {opt}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        ) : selectedField?.fieldtype === 'Check' ? (
                            <Select value={textValue} onValueChange={setTextValue}>
                                <SelectTrigger aria-label="Filter value" className="h-8 text-xs">
                                    <SelectValue placeholder="Select Yes / No" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="1">Yes</SelectItem>
                                    <SelectItem value="0">No</SelectItem>
                                </SelectContent>
                            </Select>
                        ) : (
                            <Input
                                type={isNumericField ? 'number' : 'text'}
                                aria-label="Filter value"
                                value={textValue}
                                onChange={(e) => setTextValue(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleApply();
                                    }
                                }}
                                placeholder={isNumericField ? 'Enter number...' : 'Enter value...'}
                                className="h-8 text-xs"
                            />
                        )}
                    </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => setOpen(false)}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs"
                        disabled={!canApply}
                        onClick={handleApply}
                    >
                        Apply Filter
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
};

// ============================================================================
// Main DefaultList Component
// ============================================================================

interface DefaultListProps {
    doctype: string;
    readOnly?: boolean;
    initialView?: ListViewMode;
    columns?: readonly string[];
}

const DefaultList: React.FC<DefaultListProps> = ({
    doctype,
    readOnly = false,
    initialView,
    columns: propColumns,
}) => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { toast } = useToast();
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
    const selectedNames = useMemo(() => Array.from(selectedItems), [selectedItems]);
    const bulkActions = useListBulkActions(doctype);
    const rowActions = useListRowActions(doctype);
    const toolbarButtons = useListToolbarButtons(doctype);
    const registryColumns = useListVisibleColumns(doctype);
    const allowedColumns = propColumns ?? registryColumns;
    const [listClientSettings, setListClientSettings] = useState<ListViewClientSettings | null>(null);

    // Sheet State (JIRA-style split view, shared across List, Kanban, and Calendar)
    const [selectedDocName, setSelectedDocName] = useState<string | null>(null);

    // View Mode State synced with `initialView` and `?view=list|kanban|calendar`
    const urlView = parseViewParam(searchParams.get('view'));
    const [activeView, setActiveView] = useState<ListViewMode>(
        () => initialView ?? urlView ?? 'list'
    );

    const prevInitialViewRef = useRef<ListViewMode | undefined>(initialView);
    useEffect(() => {
        if (initialView !== prevInitialViewRef.current) {
            prevInitialViewRef.current = initialView;
            setActiveView(initialView ?? parseViewParam(searchParams.get('view')) ?? 'list');
        }
    }, [initialView, searchParams]);

    const prevUrlViewRef = useRef<ListViewMode | null>(urlView);
    useEffect(() => {
        if (urlView !== prevUrlViewRef.current) {
            prevUrlViewRef.current = urlView;
            if (urlView !== null) {
                setActiveView(urlView);
            } else if (!initialView) {
                setActiveView('list');
            }
        }
    }, [urlView, initialView]);

    const handleViewChange = useCallback(
        (nextView: ListViewMode) => {
            setActiveView(nextView);
            const nextUrlView = nextView === 'list' ? null : nextView;
            prevUrlViewRef.current = nextUrlView;
            setSearchParams(
                (prev) => {
                    const next = new URLSearchParams(prev);
                    if (nextView === 'list') {
                        next.delete('view');
                    } else {
                        next.set('view', nextView);
                    }
                    return next;
                },
                { replace: true }
            );
        },
        [setSearchParams]
    );

    const {
        data,
        total,
        page,
        pageSize,
        filters,
        orderBy,
        orderDir,
        isLoading,
        error,
        meta,
        docperms,
        refresh,
        goToPage,
        setPageSize,
        setSort,
        setFilters,
        clearFilters,
        deleteItem,
        deleteItems,
    } = useListController({ doctype, allowedColumns });

    const handleSortColumn = useCallback(
        (fieldname: string) => {
            if (orderBy !== fieldname) {
                void setSort(fieldname, 'asc');
            } else if (orderDir === 'asc') {
                void setSort(fieldname, 'desc');
            } else {
                void setSort(undefined);
            }
        },
        [orderBy, orderDir, setSort]
    );

    // Ordering half of List View Settings (the selection half already rides along on meta's
    // in_list_view flags — see lib/listColumns.ts). Absent settings return {}, which is fine.
    const [listSettings, setListSettings] = useState<ListViewSettings | null>(null);
    useEffect(() => {
        let cancelled = false;
        getFrappeClient()
            .call<ListViewSettings>('frappe.desk.listview.get_list_settings', { doctype })
            .then((s) => !cancelled && setListSettings(s ?? null))
            .catch(() => !cancelled && setListSettings(null));
        return () => {
            cancelled = true;
        };
    }, [doctype]);

    // Load enabled Frappe `Client Script` records with view = "List" (`frappe.listview_settings`)
    const dataRef = useRef(data);
    dataRef.current = data;
    const selectedItemsRef = useRef(selectedItems);
    selectedItemsRef.current = selectedItems;
    const refreshRef = useRef(refresh);
    refreshRef.current = refresh;
    const VIRTUALIZATION_THRESHOLD = 50;
    const listScrollRef = useRef<HTMLDivElement>(null);
    const listVirtualizer = useVirtualizer({
        count: data.length >= VIRTUALIZATION_THRESHOLD ? data.length : 0,
        getScrollElement: () => listScrollRef.current,
        estimateSize: () => 44,
        overscan: 8,
        initialRect: { width: 1000, height: 600 },
    });

    useEffect(() => {
        let cancelled = false;
        const disposers: (() => void)[] = [];
        setListClientSettings(null);

        const listviewProxy = createDeskListViewProxy({
            doctype,
            meta,
            getData: () => dataRef.current,
            getSelectedNames: () => selectedItemsRef.current,
            refresh: () => refreshRef.current(),
            addToolbarButton: (label, handler, group) => {
                disposers.push(ListRegistry.addToolbarButton(doctype, { label, group, onClick: handler }));
            },
            addBulkAction: (label, handler) => {
                disposers.push(ListRegistry.addBulkAction(doctype, { label, onClick: () => handler() }));
            },
        });

        const runListScripts = async () => {
            if (isDeskRuntimeEnabled()) {
                ensureDeskRuntimeInstalled();
                await awaitDeskRuntimeIfBooting().catch(() => undefined);
                if (cancelled) return;
                setActiveDeskList(listviewProxy);
                if (meta?.__list_js) {
                    evaluateDeskScript(meta.__list_js, `${doctype}.__list_js`, 'doctype_js', doctype);
                }
                if (meta?.__custom_list_js) {
                    evaluateDeskScript(meta.__custom_list_js, `${doctype}.__custom_list_js`, 'doctype_js', doctype);
                }
            }

            const compatSettings = !meta?.__custom_list_js
                ? await loadAndRunListClientScripts(doctype)
                : undefined;
            const deskSettings = isDeskRuntimeEnabled()
                ? getOrCreateFrappeRuntime().listview_settings?.[doctype]
                : undefined;
            const settings = compatSettings ?? deskSettings ?? null;

            if (cancelled || !settings) return;
            setListClientSettings(settings);

            try {
                await settings.onload?.(listviewProxy);
                await settings.refresh?.(listviewProxy);
            } catch (err) {
                console.error(`[SmartList] List Client Script hook error for "${doctype}":`, err);
            }
        };

        void runListScripts();

        return () => {
            cancelled = true;
            setActiveDeskList(null);
            for (const dispose of disposers) {
                dispose();
            }
        };
    }, [doctype, meta?.__list_js, meta?.__custom_list_js]);

    const permCtx = useMemo<PermissionContext>(
        () => ({ docperms, ...getPermissionSession() }),
        [docperms]
    );
    const columns = useMemo(
        () => resolveListColumns(meta, listSettings, permCtx, allowedColumns),
        [meta, listSettings, permCtx, allowedColumns]
    );

    // Derived from `columns`, NOT captured once by useState — `meta` is null on first render, so
    // seeding this from useState's initializer froze it at the pre-meta value forever and the
    // table rendered only its two hardcoded columns (ID and Status) no matter what the doctype
    // declared.
    const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
    const visibleColumns = useMemo(
        () => columns.filter((c) => !hiddenColumns.has(c)),
        [columns, hiddenColumns]
    );

    const fieldByName = useMemo(
        () => new Map((meta?.fields ?? []).map((f) => [f.fieldname, f])),
        [meta]
    );

    // Filter configuration derived from DocTypeMeta
    const filterableFields = useMemo(() => getFilterableFields(meta), [meta]);
    const primaryDateField = useMemo(() => getPrimaryDateFilterField(meta), [meta]);
    const dateFilterField = primaryDateField.fieldname;

    // Combined server-side filters (authoritative source shared across List, Kanban, Calendar)
    const combinedFilters = filters;

    const activeDateRange = useMemo<[string, string] | null>(() => {
        const match = combinedFilters.find(
            (f) => f.fieldname === dateFilterField && f.operator === 'between'
        );
        if (
            match &&
            Array.isArray(match.value) &&
            match.value.length === 2 &&
            typeof match.value[0] === 'string' &&
            typeof match.value[1] === 'string'
        ) {
            return [match.value[0], match.value[1]];
        }
        return null;
    }, [combinedFilters, dateFilterField]);

    const docstatusTab = useMemo<DocstatusTab>(() => {
        const match = combinedFilters.find(
            (f) => f.fieldname === 'docstatus' && f.operator === '='
        );
        if (match?.value === 0) return 'drafts';
        if (match?.value === 1) return 'submitted';
        if (match?.value === 2) return 'cancelled';
        return 'all';
    }, [combinedFilters]);

    const handleDateRangeChange = useCallback(
        (range: [string, string] | null) => {
            const withoutDate = combinedFilters.filter(
                (f) => !(f.fieldname === dateFilterField && f.operator === 'between')
            );
            if (!range) {
                void setFilters(withoutDate);
            } else {
                void setFilters([
                    ...withoutDate,
                    { fieldname: dateFilterField, operator: 'between', value: range },
                ]);
            }
        },
        [combinedFilters, dateFilterField, setFilters]
    );

    const handleApplyFilter = useCallback(
        (nextFilter: ListFilter) => {
            const existingIndex = combinedFilters.findIndex(
                (f) => f.fieldname === nextFilter.fieldname && f.operator === nextFilter.operator
            );
            if (existingIndex >= 0) {
                const updated = [...combinedFilters];
                updated[existingIndex] = nextFilter;
                void setFilters(updated);
            } else {
                void setFilters([...combinedFilters, nextFilter]);
            }
        },
        [combinedFilters, setFilters]
    );

    const handleRemoveFilter = useCallback(
        (index: number) => {
            const next = combinedFilters.filter((_, i) => i !== index);
            void setFilters(next);
        },
        [combinedFilters, setFilters]
    );

    const handleDocstatusTabChange = useCallback(
        (nextTab: string) => {
            const withoutDocstatus = combinedFilters.filter(
                (f) => !(f.fieldname === 'docstatus' && f.operator === '=')
            );
            if (nextTab === 'drafts' || nextTab === 'submitted' || nextTab === 'cancelled') {
                void setFilters([
                    ...withoutDocstatus,
                    { fieldname: 'docstatus', operator: '=', value: DOCSTATUS_TAB_VALUE[nextTab] },
                ]);
            } else {
                void setFilters(withoutDocstatus);
            }
        },
        [combinedFilters, setFilters]
    );

    const handleRowClick = useCallback((name: string) => {
        setSelectedDocName(name); // Open in sheet instead of navigating
    }, []);

    const handleNewDoc = useCallback(() => {
        setSelectedDocName('new'); // Open 'new' form in sheet
    }, []);

    // The DocType's own `status` field (Sales Invoice: "Unpaid"/"Paid"/"Overdue") is strictly more
    // informative than the docstatus badge, and rendering both produced two adjacent columns both
    // headed "Status". Show the real field when it exists, fall back to the badge when it doesn't.
    const hasStatusColumn = visibleColumns.includes('status');
    const isSubmittable = Boolean(meta?.is_submittable);
    const listPerms = resolveListPermissions({
        readOnly,
        meta,
        docperms,
        ...getPermissionSession(),
    });
    const canCreate = listPerms.canCreate;
    const canDelete = listPerms.canDelete;

    if (meta && meta.issingle) {
        return <SingleDocType doctype={doctype} />;
    }

    if (error) {
        const isSingleError = error.includes('TableMissingError') || error.includes('issingle');
        if (isSingleError) {
            return <SingleDocType doctype={doctype} />;
        }
        const isMissingBackgroundTask =
            doctype === 'Background Task' && /not found/i.test(error);
        return (
            <div className="p-6">
                <Card>
                    <CardContent className="pt-6 text-center space-y-3">
                        <p className="text-destructive font-medium">Error loading {doctype} list</p>
                        <p className="text-sm text-muted-foreground">{error}</p>
                        {isMissingBackgroundTask && (
                            <p className="text-xs text-muted-foreground">
                                This bench uses <span className="font-mono">RQ Job</span> for background tasks.
                            </p>
                        )}
                        <div className="flex items-center justify-center gap-2 pt-1">
                            <Button variant="outline" onClick={refresh}>Retry</Button>
                            {isMissingBackgroundTask && (
                                <Button onClick={() => navigate('/doctype/RQ%20Job')}>
                                    Open RQ Job
                                </Button>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>
        );
    }

    const normalizedSearch = searchTerm.trim().toLowerCase();
    const filteredData = normalizedSearch
        ? data.filter((item) => {
              if (item.name.toLowerCase().includes(normalizedSearch)) return true;
              return visibleColumns.some((col) => {
                  const val = item[col];
                  return val !== null && val !== undefined && String(val).toLowerCase().includes(normalizedSearch);
              });
          })
        : data;

    const shouldVirtualizeList = filteredData.length >= VIRTUALIZATION_THRESHOLD;
    const rawVirtualListItems = shouldVirtualizeList
        ? listVirtualizer.getVirtualItems().filter((vi) => vi.index < filteredData.length)
        : [];
    // jsdom reports 0px scroll container height; fall back to the first viewport slice so rows still render.
    const listFallbackWindow = shouldVirtualizeList && rawVirtualListItems.length === 0;
    const listPadTop = rawVirtualListItems.length > 0 ? rawVirtualListItems[0].start : 0;
    const listPadBottom = listFallbackWindow
        ? Math.max(0, (filteredData.length - 30) * 44)
        : rawVirtualListItems.length > 0
            ? Math.max(0, filteredData.length * 44 - rawVirtualListItems[rawVirtualListItems.length - 1].end)
            : 0;
    const renderedListEntries = shouldVirtualizeList
        ? listFallbackWindow
            ? filteredData.slice(0, 30).map((item, rowIndex) => ({ item, rowIndex, key: item.name }))
            : rawVirtualListItems.map((vi) => ({ item: filteredData[vi.index], rowIndex: vi.index, key: filteredData[vi.index].name }))
        : filteredData.map((item, rowIndex) => ({ item, rowIndex, key: item.name }));

    const handleDelete = async (name: string) => {
        try {
            await deleteItem(name);
            toast({ title: 'Deleted', description: `${doctype} "${name}" deleted.` });
            if (selectedDocName === name) setSelectedDocName(null);
        } catch {
            toast({ title: 'Error', description: 'Failed to delete', variant: 'destructive' });
        }
    };

    const toggleSelectItem = (name: string, checked?: boolean) => {
        const newSelected = new Set(selectedItems);
        const shouldSelect = checked !== undefined ? checked : !newSelected.has(name);
        if (shouldSelect) newSelected.add(name);
        else newSelected.delete(name);
        setSelectedItems(newSelected);
    };

    const allRowsSelected = filteredData.length > 0 && selectedItems.size === filteredData.length;
    const someRowsSelected = selectedItems.size > 0 && selectedItems.size < filteredData.length;
    const selectAllState: boolean | 'indeterminate' = allRowsSelected
        ? true
        : someRowsSelected
          ? 'indeterminate'
          : false;

    const handleBulkDelete = async () => {
        try {
            await deleteItems(Array.from(selectedItems));
            setSelectedItems(new Set());
            toast({ title: 'Deleted', description: `${selectedItems.size} items deleted.` });
        } catch {
            toast({ title: 'Error', description: 'Failed to delete items', variant: 'destructive' });
        }
    };

    const handleExport = async (fileFormatType: 'CSV' | 'Excel') => {
        if (!meta) return;
        try {
            await exportList({
                doctype,
                meta,
                fileFormatType,
                selectedNames: selectedItems.size > 0 ? Array.from(selectedItems) : undefined,
            });
        } catch {
            toast({ title: 'Error', description: 'Failed to export records', variant: 'destructive' });
        }
    };

    const totalPages = total !== null ? Math.ceil(total / pageSize) : null;
    const isSheetOpen = selectedDocName !== null;
    const visibleBulkActions =
        selectedNames.length > 0
            ? bulkActions.filter((action) => (action.condition ? action.condition(selectedNames) : true))
            : [];

    const displayColumns = visibleColumns.filter((c) => c !== 'docstatus');
    const totalColumnCount = displayColumns.length + (hasStatusColumn ? 4 : 5);

    return (
        <div className="flex flex-1 flex-col gap-4 bg-background p-4 md:p-6">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-baseline gap-2.5">
                    <h2 className="text-2xl font-semibold tracking-tight">{doctype}</h2>
                    {total !== null && (
                        <Badge
                            variant="secondary"
                            className="font-medium tabular-nums text-muted-foreground"
                        >
                            {total.toLocaleString()} {total === 1 ? 'record' : 'records'}
                        </Badge>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {canDelete && selectedItems.size > 0 && (
                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button variant="destructive" size="sm" className="h-9 gap-1.5">
                                    <Trash2 className="size-4" />
                                    Delete ({selectedItems.size})
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                        This action cannot be undone. This will permanently delete the selected records.
                                    </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                    <AlertDialogAction onClick={handleBulkDelete}>Delete</AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    )}
                    {visibleBulkActions.map((action, index) => (
                        <Button
                            key={`bulk-${action.label}-${index}`}
                            variant="outline"
                            size="sm"
                            className="h-9"
                            onClick={() => action.onClick(selectedNames)}
                        >
                            {action.label}
                        </Button>
                    ))}
                    {toolbarButtons.map((btn, index) => (
                        <Button
                            key={`toolbar-${btn.label}-${index}`}
                            variant="outline"
                            size="sm"
                            className="h-9"
                            onClick={btn.onClick}
                        >
                            {btn.label}
                        </Button>
                    ))}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" className="h-9" disabled={!meta}>
                                <Download className="mr-2 size-4" />
                                Export{selectedItems.size > 0 ? ` (${selectedItems.size})` : ''}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => handleExport('CSV')}>Export as CSV</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleExport('Excel')}>Export as Excel</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {!readOnly && meta?.allow_import ? (
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-9"
                            onClick={() => navigate('/doctype/Data Import/new', { state: { referenceDoctype: doctype } })}
                        >
                            <Upload className="mr-2 size-4" />
                            Import
                        </Button>
                    ) : null}
                    {canCreate && (
                        <Button size="sm" onClick={handleNewDoc} className="h-9">
                            <PlusCircle className="mr-2 size-4" />
                            New {doctype}
                        </Button>
                    )}
                </div>
            </div>

            {/* Shared View Switcher, Submittable Tabs & Server-Side Filters */}
            <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                        {/* Segmented View Switcher */}
                        <div
                            role="group"
                            aria-label="View mode"
                            className="inline-flex h-control items-center rounded-md border bg-muted p-1"
                        >
                            {VIEW_MODE_OPTIONS.map(({ mode, label, icon: Icon }) => {
                                const isActive = activeView === mode;
                                return (
                                    <Button
                                        key={mode}
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        aria-pressed={isActive}
                                        onClick={() => handleViewChange(mode)}
                                        className={cn(
                                            'h-full gap-1.5 rounded-sm px-2.5 text-xs font-medium',
                                            isActive
                                                ? 'bg-background text-primary shadow-sm hover:bg-background'
                                                : 'text-muted-foreground hover:bg-transparent hover:text-foreground'
                                        )}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        <span>{label}</span>
                                    </Button>
                                );
                            })}
                        </div>

                        {/* Real Submittable Status Tabs */}
                        {isSubmittable && (
                            <Tabs value={docstatusTab} onValueChange={handleDocstatusTabChange}>
                                <TabsList>
                                    <TabsTrigger value="all">All</TabsTrigger>
                                    <TabsTrigger value="drafts">Drafts</TabsTrigger>
                                    <TabsTrigger value="submitted">Submitted</TabsTrigger>
                                    <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
                                </TabsList>
                            </Tabs>
                        )}
                    </div>

                    {/* Shared Date Range & Field Filter Controls */}
                    <div className="flex flex-wrap items-center gap-2">
                        <DateRangePicker
                            value={activeDateRange}
                            onChange={handleDateRangeChange}
                            placeholder={`${primaryDateField.label} range`}
                            aria-label={`${primaryDateField.label} range`}
                            className="w-[220px] sm:w-[240px]"
                        />
                        <FilterPopover
                            filterableFields={filterableFields}
                            activeFilterCount={combinedFilters.length}
                            onApplyFilter={handleApplyFilter}
                        />
                    </div>
                </div>

                {/* Active Filter Chips */}
                {combinedFilters.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
                        {combinedFilters.map((filter, index) => {
                            const fieldLabel = filterFieldLabel(meta, filter.fieldname);
                            const formattedValue = formatFilterValue(filter, fieldByName.get(filter.fieldname));
                            return (
                                <Badge
                                    key={`${filter.fieldname}-${filter.operator}-${index}`}
                                    variant="secondary"
                                    className="gap-1.5 py-1 pl-2.5 pr-1.5 text-xs font-normal"
                                >
                                    <span className="font-medium">{fieldLabel}</span>
                                    <span className="text-muted-foreground">{filter.operator}</span>
                                    <span>{formattedValue}</span>
                                    <button
                                        type="button"
                                        aria-label={`Remove ${fieldLabel} filter`}
                                        onClick={() => handleRemoveFilter(index)}
                                        className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                </Badge>
                            );
                        })}
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => void clearFilters()}
                        >
                            Clear all
                        </Button>
                    </div>
                )}
            </div>

            {/* Active View Body */}
            {activeView === 'kanban' ? (
                meta ? (
                    <KanbanView
                        doctype={doctype}
                        meta={meta}
                        filters={combinedFilters}
                        readOnly={readOnly}
                        embedded
                        onSelectRecord={handleRowClick}
                    />
                ) : (
                    <Card>
                        <CardContent className="py-12 text-center text-sm text-muted-foreground">
                            Loading {doctype}...
                        </CardContent>
                    </Card>
                )
            ) : activeView === 'calendar' ? (
                meta ? (
                    <CalendarView
                        doctype={doctype}
                        meta={meta}
                        filters={combinedFilters}
                        embedded
                        onSelectRecord={handleRowClick}
                    />
                ) : (
                    <Card>
                        <CardContent className="py-12 text-center text-sm text-muted-foreground">
                            Loading {doctype}...
                        </CardContent>
                    </Card>
                )
            ) : activeView === 'sheet' ? (
                meta ? (
                    <SheetView
                        doctype={doctype}
                        meta={meta}
                        docperms={docperms}
                        filters={combinedFilters}
                        columns={visibleColumns}
                        readOnly={readOnly}
                        embedded
                        onSelectRecord={handleRowClick}
                        onSaved={refresh}
                    />
                ) : (
                    <Card>
                        <CardContent className="py-12 text-center text-sm text-muted-foreground">
                            Loading {doctype}...
                        </CardContent>
                    </Card>
                )
            ) : activeView === 'gantt' ? (
                meta ? (
                    <GanttView
                        doctype={doctype}
                        meta={meta}
                        filters={combinedFilters}
                        readOnly={readOnly}
                        embedded
                        onSelectRecord={handleRowClick}
                        onSaved={refresh}
                    />
                ) : (
                    <Card>
                        <CardContent className="py-12 text-center text-sm text-muted-foreground">
                            Loading {doctype}...
                        </CardContent>
                    </Card>
                )
            ) : (
                <div className="flex flex-col gap-3">
                    {/* DataTable Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="relative w-full max-w-xs">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                placeholder={`Filter ${doctype.toLowerCase()}...`}
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="h-8 pl-8 pr-7"
                            />
                            {searchTerm && (
                                <button
                                    type="button"
                                    aria-label="Clear search"
                                    onClick={() => setSearchTerm('')}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                >
                                    <X className="size-3.5" />
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5">
                                        <SlidersHorizontal className="size-3.5" />
                                        <span>View</span>
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-44">
                                    <DropdownMenuLabel className="text-xs text-muted-foreground">
                                        Toggle columns
                                    </DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    {columns.map((col) => (
                                        <DropdownMenuCheckboxItem
                                            key={col}
                                            checked={!hiddenColumns.has(col)}
                                            onCheckedChange={(checked) => {
                                                setHiddenColumns((prev) => {
                                                    const next = new Set(prev);
                                                    if (checked) next.delete(col);
                                                    else next.add(col);
                                                    return next;
                                                });
                                            }}
                                        >
                                            {columnLabel(meta, col)}
                                        </DropdownMenuCheckboxItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1.5"
                                onClick={refresh}
                                disabled={isLoading}
                            >
                                <RefreshCw className={cn('size-3.5', isLoading && 'animate-spin')} />
                                <span className="hidden sm:inline">Refresh</span>
                            </Button>
                        </div>
                    </div>

                    {/* Standard shadcn Data Table */}
                    <div
                        ref={listScrollRef}
                        className={cn(
                            'rounded-lg border bg-card shadow-sm',
                            shouldVirtualizeList ? 'max-h-[70vh] overflow-auto' : 'overflow-hidden'
                        )}
                    >
                        <Table>
                            <TableHeader className={cn('bg-muted/50', shouldVirtualizeList && 'sticky top-0 z-10')}>
                                <TableRow className="hover:bg-muted/50">
                                    <TableHead className="w-10 px-2 text-center text-xs font-medium text-muted-foreground">
                                        #
                                    </TableHead>
                                    <TableHead className="w-10 px-2">
                                        <Checkbox
                                            aria-label="Select all rows"
                                            checked={selectAllState}
                                            onCheckedChange={(checked) => {
                                                if (checked === true) {
                                                    setSelectedItems(new Set(filteredData.map((d) => d.name)));
                                                } else {
                                                    setSelectedItems(new Set());
                                                }
                                            }}
                                        />
                                    </TableHead>
                                    <TableHead className="whitespace-nowrap">
                                        <SortableColumnHeader
                                            label="Name"
                                            fieldname="name"
                                            activeOrderBy={orderBy}
                                            activeOrderDir={orderDir}
                                            onSort={handleSortColumn}
                                        />
                                    </TableHead>
                                    {displayColumns.map((col) => {
                                        const df = fieldByName.get(col);
                                        const isNumeric = Boolean(df && RIGHT_ALIGNED_FIELDTYPES.has(df.fieldtype));
                                        return (
                                            <TableHead
                                                key={col}
                                                className={cn('whitespace-nowrap', isNumeric && 'text-right')}
                                            >
                                                <SortableColumnHeader
                                                    label={columnLabel(meta, col)}
                                                    fieldname={col}
                                                    activeOrderBy={orderBy}
                                                    activeOrderDir={orderDir}
                                                    alignRight={isNumeric}
                                                    onSort={handleSortColumn}
                                                />
                                            </TableHead>
                                        );
                                    })}
                                    {!hasStatusColumn && (
                                        <TableHead className="whitespace-nowrap text-xs font-medium text-muted-foreground">
                                            Status
                                        </TableHead>
                                    )}
                                    <TableHead className="w-12" />
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {isLoading ? (
                                    Array.from({ length: 6 }).map((_, rowIdx) => (
                                        <TableRow key={`skeleton-${rowIdx}`} className="hover:bg-transparent">
                                            <TableCell className="px-2 text-center">
                                                <Skeleton className="mx-auto h-3.5 w-4" />
                                            </TableCell>
                                            <TableCell className="px-2">
                                                <Skeleton className="size-4 rounded-sm" />
                                            </TableCell>
                                            <TableCell>
                                                <Skeleton className="h-4 w-36" />
                                            </TableCell>
                                            {displayColumns.map((col) => (
                                                <TableCell key={col}>
                                                    <Skeleton className="h-4 w-24" />
                                                </TableCell>
                                            ))}
                                            {!hasStatusColumn && (
                                                <TableCell>
                                                    <Skeleton className="h-5 w-16 rounded-full" />
                                                </TableCell>
                                            )}
                                            <TableCell />
                                        </TableRow>
                                    ))
                                ) : filteredData.length === 0 ? (
                                    <TableRow className="hover:bg-transparent">
                                        <TableCell colSpan={totalColumnCount} className="h-40 text-center">
                                            <div className="flex flex-col items-center justify-center gap-2 py-4">
                                                <FileText className="size-8 text-muted-foreground/40" />
                                                <p className="text-sm font-medium text-foreground">
                                                    No {doctype.toLowerCase()} records found
                                                </p>
                                                <p className="text-xs text-muted-foreground">
                                                    {combinedFilters.length > 0 || searchTerm
                                                        ? 'Try adjusting your search or clearing active filters.'
                                                        : canCreate
                                                          ? `Get started by creating your first ${doctype.toLowerCase()}.`
                                                          : 'No records are available yet.'}
                                                </p>
                                                <div className="mt-1 flex items-center gap-2">
                                                    {(combinedFilters.length > 0 || searchTerm) && (
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-8 text-xs"
                                                            onClick={() => {
                                                                setSearchTerm('');
                                                                if (combinedFilters.length > 0) {
                                                                    void clearFilters();
                                                                }
                                                            }}
                                                        >
                                                            Reset filters
                                                        </Button>
                                                    )}
                                                    {canCreate && (
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            className="h-8 gap-1.5 text-xs"
                                                            onClick={handleNewDoc}
                                                        >
                                                            <PlusCircle className="size-3.5" />
                                                            New {doctype}
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    <>
                                    {listPadTop > 0 && (
                                        <tr aria-hidden="true">
                                            <td colSpan={totalColumnCount} style={{ height: listPadTop, padding: 0, border: 0 }} />
                                        </tr>
                                    )}
                                    {renderedListEntries.map(({ item, rowIndex }) => {
                                        const isSelected = selectedItems.has(item.name);
                                        return (
                                            <TableRow
                                                key={item.name}
                                                data-row-id={item.name}
                                                data-state={isSelected ? 'selected' : undefined}
                                                className="cursor-pointer transition-colors"
                                                onClick={() => handleRowClick(item.name)}
                                            >
                                                <TableCell className="w-10 px-2 py-cell text-center text-xs tabular-nums text-muted-foreground">
                                                    {(page - 1) * pageSize + rowIndex + 1}
                                                </TableCell>
                                                <TableCell
                                                    className="w-10 px-2 py-cell"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <Checkbox
                                                        aria-label={`Select ${item.name}`}
                                                        checked={isSelected}
                                                        onCheckedChange={(checked) =>
                                                            toggleSelectItem(item.name, checked === true)
                                                        }
                                                    />
                                                </TableCell>
                                                <TableCell className="py-cell font-medium text-foreground">
                                                    {item.name}
                                                </TableCell>
                                                {displayColumns.map((col) => {
                                                    const df = fieldByName.get(col);
                                                    const isNumeric = Boolean(
                                                        df && RIGHT_ALIGNED_FIELDTYPES.has(df.fieldtype)
                                                    );
                                                    const isDateCol =
                                                        col === 'creation' ||
                                                        col === 'modified' ||
                                                        df?.fieldtype === 'Date' ||
                                                        df?.fieldtype === 'Datetime';
                                                    const customStatusIndicator =
                                                        col === 'status' ? listClientSettings?.get_indicator?.(item) : null;
                                                    return (
                                                        <TableCell
                                                            key={col}
                                                            className={cn(
                                                                'py-cell',
                                                                isNumeric && 'text-right tabular-nums',
                                                                isDateCol && 'whitespace-nowrap text-muted-foreground'
                                                            )}
                                                        >
                                                            {Array.isArray(customStatusIndicator) && customStatusIndicator[0] ? (
                                                                <StatusBadge
                                                                    indicator={normalizeIndicatorColor(customStatusIndicator[1])}
                                                                    className="gap-1.5 font-medium"
                                                                >
                                                                    <span
                                                                        className="size-1.5 rounded-full bg-current"
                                                                        aria-hidden="true"
                                                                    />
                                                                    <span>{customStatusIndicator[0]}</span>
                                                                </StatusBadge>
                                                            ) : (
                                                                renderCellContent(item[col], col, df, meta)
                                                            )}
                                                        </TableCell>
                                                    );
                                                })}
                                                {!hasStatusColumn && (
                                                    <TableCell className="py-cell">
                                                        {(() => {
                                                            const customIndicator = listClientSettings?.get_indicator?.(item);
                                                            if (Array.isArray(customIndicator) && customIndicator[0]) {
                                                                return (
                                                                    <StatusBadge
                                                                        indicator={normalizeIndicatorColor(customIndicator[1])}
                                                                        className="gap-1.5 font-medium"
                                                                    >
                                                                        <span
                                                                            className="size-1.5 rounded-full bg-current"
                                                                            aria-hidden="true"
                                                                        />
                                                                        <span>{customIndicator[0]}</span>
                                                                    </StatusBadge>
                                                                );
                                                            }
                                                            return <DocstatusBadge docstatus={item.docstatus} />;
                                                        })()}
                                                    </TableCell>
                                                )}
                                                <TableCell
                                                    className="w-12 py-cell text-right"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger asChild>
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                aria-label={`Actions for ${item.name}`}
                                                                className="size-8 text-muted-foreground hover:text-foreground"
                                                            >
                                                                <MoreHorizontal className="size-4" />
                                                            </Button>
                                                        </DropdownMenuTrigger>
                                                        <DropdownMenuContent align="end" className="w-44">
                                                            <DropdownMenuItem onClick={() => handleRowClick(item.name)}>
                                                                Open
                                                            </DropdownMenuItem>
                                                            <DropdownMenuItem asChild>
                                                                <a
                                                                    href={`/doctype/${encodeURIComponent(doctype)}/${encodeURIComponent(item.name)}`}
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                    className="flex items-center justify-between"
                                                                >
                                                                    <span>Open in new tab</span>
                                                                    <ExternalLink className="size-3.5 text-muted-foreground" />
                                                                </a>
                                                            </DropdownMenuItem>
                                                            {rowActions.length > 0 && <DropdownMenuSeparator />}
                                                            {rowActions.map((action, index) => (
                                                                <DropdownMenuItem
                                                                    key={`row-${action.label}-${index}`}
                                                                    onClick={() => action.onClick(item.name)}
                                                                >
                                                                    {action.label}
                                                                </DropdownMenuItem>
                                                            ))}
                                                            {canDelete && (
                                                                <>
                                                                    <DropdownMenuSeparator />
                                                                    <AlertDialog>
                                                                        <AlertDialogTrigger asChild>
                                                                            <DropdownMenuItem
                                                                                className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                                                                                onSelect={(e) => e.preventDefault()}
                                                                            >
                                                                                <Trash2 className="mr-2 size-3.5" />
                                                                                Delete
                                                                            </DropdownMenuItem>
                                                                        </AlertDialogTrigger>
                                                                        <AlertDialogContent>
                                                                            <AlertDialogHeader>
                                                                                <AlertDialogTitle>Delete {item.name}?</AlertDialogTitle>
                                                                                <AlertDialogDescription>
                                                                                    This action cannot be undone.
                                                                                </AlertDialogDescription>
                                                                            </AlertDialogHeader>
                                                                            <AlertDialogFooter>
                                                                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                                                <AlertDialogAction onClick={() => handleDelete(item.name)}>
                                                                                    Delete
                                                                                </AlertDialogAction>
                                                                            </AlertDialogFooter>
                                                                        </AlertDialogContent>
                                                                    </AlertDialog>
                                                                </>
                                                            )}
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                    {listPadBottom > 0 && (
                                        <tr aria-hidden="true">
                                            <td colSpan={totalColumnCount} style={{ height: listPadBottom, padding: 0, border: 0 }} />
                                        </tr>
                                    )}
                                    </>
                                )}
                            </TableBody>
                        </Table>
                    </div>

                    {/* Standard shadcn DataTable Pagination Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-4 px-1 pt-1">
                        <div className="text-sm text-muted-foreground">
                            {selectedItems.size} of {filteredData.length} row(s) selected.
                            {total !== null && (
                                <span className="ml-2 hidden sm:inline">
                                    ({total.toLocaleString()} total)
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-4 lg:gap-8">
                            <div className="flex items-center gap-2">
                                <p className="text-sm font-medium">Rows per page</p>
                                <Select
                                    value={String(pageSize)}
                                    onValueChange={(nextSize) => void setPageSize(Number(nextSize))}
                                >
                                    <SelectTrigger
                                        aria-label="Rows per page"
                                        className="h-8 w-[70px] text-xs"
                                    >
                                        <SelectValue placeholder={String(pageSize)} />
                                    </SelectTrigger>
                                    <SelectContent side="top">
                                        {PAGE_SIZE_OPTIONS.map((size) => (
                                            <SelectItem key={size} value={String(size)}>
                                                {size}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="flex min-w-[100px] items-center justify-center text-sm font-medium tabular-nums">
                                Page {page} of {totalPages || 1}
                            </div>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="hidden size-8 lg:inline-flex"
                                    onClick={() => void goToPage(1)}
                                    disabled={page <= 1}
                                >
                                    <span className="sr-only">Go to first page</span>
                                    <ChevronsLeft className="size-4" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="size-8"
                                    onClick={() => void goToPage(page - 1)}
                                    disabled={page <= 1}
                                >
                                    <span className="sr-only">Go to previous page</span>
                                    <ChevronLeft className="size-4" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="size-8"
                                    onClick={() => void goToPage(page + 1)}
                                    disabled={totalPages !== null ? page >= totalPages : data.length < pageSize}
                                >
                                    <span className="sr-only">Go to next page</span>
                                    <ChevronRight className="size-4" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="hidden size-8 lg:inline-flex"
                                    onClick={() => {
                                        if (totalPages) void goToPage(totalPages);
                                    }}
                                    disabled={!totalPages || page >= totalPages}
                                >
                                    <span className="sr-only">Go to last page</span>
                                    <ChevronsRight className="size-4" />
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Split View Sheet for Forms */}
            <Sheet open={isSheetOpen} onOpenChange={(open) => !open && setSelectedDocName(null)}>
                <SheetContent
                    side="right"
                    className="w-full sm:max-w-[800px] p-0 overflow-y-auto [&>button]:hidden"
                >
                    <SheetHeader className="sr-only">
                        <SheetTitle>
                            {selectedDocName === 'new' ? `New ${doctype}` : selectedDocName}
                        </SheetTitle>
                        <SheetDescription>
                            {selectedDocName === 'new'
                                ? `Create a new ${doctype} record`
                                : `View or edit ${doctype} ${selectedDocName ?? ''}`}
                        </SheetDescription>
                    </SheetHeader>
                    <div className="h-full">
                        {selectedDocName && (
                            <SmartForm
                                doctype={doctype}
                                name={selectedDocName === 'new' ? undefined : selectedDocName}
                                onClose={() => setSelectedDocName(null)}
                            />
                        )}
                    </div>
                </SheetContent>
            </Sheet>
        </div>
    );
};

// ============================================================================
// Helper Functions
// ============================================================================

/** The DocType's own label for a column, falling back to a de-underscored fieldname. Using the
 *  real label matters for fields whose fieldname reads nothing like the UI term users know
 *  (e.g. `base_rounded_total` → "Rounded Total (Company Currency)"). */
function columnLabel(meta: DocTypeMeta | null, fieldname: string): string {
    const df = meta?.fields?.find((f) => f.fieldname === fieldname);
    return df?.label || fieldname.replace(/_/g, ' ');
}

function filterFieldLabel(meta: DocTypeMeta | null, fieldname: string): string {
    if (fieldname === 'docstatus') return 'Document Status';
    if (fieldname === 'creation') return 'Created On';
    if (fieldname === 'modified') return 'Last Modified';
    return columnLabel(meta, fieldname);
}

function formatFilterValue(filter: ListFilter, df?: DocField): string {
    if (filter.fieldname === 'docstatus') {
        if (filter.value === 0) return 'Draft';
        if (filter.value === 1) return 'Submitted';
        if (filter.value === 2) return 'Cancelled';
    }
    const isDateColumn =
        filter.fieldname === 'creation' ||
        filter.fieldname === 'modified' ||
        df?.fieldtype === 'Date' ||
        df?.fieldtype === 'Datetime';
    if (Array.isArray(filter.value)) {
        if (filter.value.length === 2 && isDateColumn) {
            return `${formatDate(filter.value[0])} – ${formatDate(filter.value[1])}`;
        }
        return filter.value.map(String).join(', ');
    }
    if (df?.fieldtype === 'Check') {
        return filter.value === 1 || filter.value === '1' || filter.value === true ? 'Yes' : 'No';
    }
    if (isDateColumn) {
        return formatDate(filter.value);
    }
    if (filter.operator === 'like' && typeof filter.value === 'string') {
        return filter.value.replace(/^%+|%+$/g, '') || filter.value;
    }
    return String(filter.value ?? '');
}

function renderCellContent(
    value: Document[string],
    column: string,
    df?: DocField,
    meta?: DocTypeMeta | null
): React.ReactNode {
    if (value === null || value === undefined || value === '') {
        return <span className="text-muted-foreground">-</span>;
    }

    if (column === 'status') {
        const text = String(value);
        const stateMatch = meta?.states?.find(
            (s) => s.title.toLowerCase() === text.toLowerCase() && s.color
        );
        if (stateMatch?.color) {
            return (
                <StatusBadge indicator={normalizeIndicatorColor(stateMatch.color)} className="gap-1.5 font-medium">
                    <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                    <span>{text}</span>
                </StatusBadge>
            );
        }
        const tone = DEFAULT_STATUS_TONES[text.toLowerCase()] ?? 'neutral';
        return (
            <StatusBadge tone={tone} className="gap-1.5 font-medium">
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                <span>{text}</span>
            </StatusBadge>
        );
    }

    if (column === 'creation' || column === 'modified' || df?.fieldtype === 'Date' || df?.fieldtype === 'Datetime') {
        return formatDate(value);
    }

    if (df?.fieldtype === 'Int' || df?.fieldtype === 'Long Int') {
        return formatNumber(value, { decimals: 0 });
    }

    if (df?.fieldtype === 'Currency' || df?.fieldtype === 'Float') {
        return formatNumber(value);
    }

    if (df?.fieldtype === 'Percent') {
        return `${formatNumber(value)}%`;
    }

    // Frappe sends Check fields as 0/1 integers, never JS booleans.
    if (df?.fieldtype === 'Check' || typeof value === 'boolean') {
        const isYes = Boolean(value);
        return (
            <Badge variant="outline" className={cn('font-normal', !isYes && 'text-muted-foreground')}>
                {isYes ? 'Yes' : 'No'}
            </Badge>
        );
    }

    return String(value);
}

export default SmartList;
