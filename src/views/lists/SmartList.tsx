import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useListController, type ListFilter } from '../../hooks/useListController';
import {
    useDocTypeDefaultView,
    useDocTypeList,
    useListBulkActions,
    useListRowActions,
} from '../../hooks/useRegistry';
import { ExtensionErrorBoundary } from '../../core/registry/ExtensionErrorBoundary';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { StatusBadge } from '../../components/StatusBadge';
import { docstatusTone } from '../../lib/indicator';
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
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../../components/ui/sheet';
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
    DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { DatePicker, DateTimePicker, DateRangePicker } from '../../components/ui/date-picker';
import { CalendarView } from '../../components/views/CalendarView';
import { KanbanView } from '../../components/views/KanbanView';
import {
    ChevronLeft,
    ChevronRight,
    SlidersHorizontal,
    PlusCircle,
    GripVertical,
    MoreHorizontal,
    Download,
    Upload,
    LayoutList,
    Kanban,
    Calendar,
    Filter,
    X,
} from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { formatDate } from '../../lib/format/formatDate';
import { exportList } from '../../lib/export';
import { resolveListColumns, type ListViewSettings } from '../../lib/listColumns';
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
}

/**
 * SmartList - SMVC-based dynamic list component with List, Kanban, and Calendar views
 * sharing server-side filters, date ranges, submittable tabs, and the split-view Sheet.
 */
const SmartList: React.FC<SmartListProps> = ({ doctype: doctypeProp, initialView }) => {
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

    return (
        <DefaultList
            key={doctype}
            doctype={doctype}
            readOnly={defaultView === 'readonly'}
            initialView={initialView}
        />
    );
};

// ============================================================================
// Constants & Filter Helpers
// ============================================================================

/** Desk-style docstatus label + glyph; colour comes from the shared docstatusTone mapping. */
const DOCSTATUS_DISPLAY: Record<0 | 1 | 2, { glyph: string; label: string }> = {
    0: { glyph: '☼', label: 'Draft' },
    1: { glyph: '✓', label: 'Submitted' },
    2: { glyph: '×', label: 'Cancelled' },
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
    if (param === 'list' || param === 'kanban' || param === 'calendar') {
        return param;
    }
    return null;
}

const DocstatusBadge: React.FC<{ docstatus?: 0 | 1 | 2 }> = ({ docstatus }) => {
    const { glyph, label } = DOCSTATUS_DISPLAY[docstatus ?? 0];
    return (
        <StatusBadge tone={docstatusTone(docstatus)}>
            <span className="mr-1.5 text-[10px]">{glyph}</span> {label}
        </StatusBadge>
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
}

const DefaultList: React.FC<DefaultListProps> = ({ doctype, readOnly = false, initialView }) => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { toast } = useToast();
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
    const selectedNames = useMemo(() => Array.from(selectedItems), [selectedItems]);
    const bulkActions = useListBulkActions(doctype);
    const rowActions = useListRowActions(doctype);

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
        isLoading,
        error,
        meta,
        refresh,
        goToPage,
        setFilters,
        clearFilters,
        deleteItem,
        deleteItems,
    } = useListController({ doctype });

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

    const columns = useMemo(() => resolveListColumns(meta, listSettings), [meta, listSettings]);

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

    if (meta && meta.issingle) {
        return <SingleDocType doctype={doctype} />;
    }

    if (error) {
        const isSingleError = error.includes('TableMissingError') || error.includes('issingle');
        if (isSingleError) {
            return <SingleDocType doctype={doctype} />;
        }
        return (
            <div className="p-6">
                <Card>
                    <CardContent className="pt-6 text-center">
                        <p className="text-destructive mb-2">Error loading {doctype} list</p>
                        <p className="text-sm text-muted-foreground mb-4">{error}</p>
                        <Button onClick={refresh}>Retry</Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    const filteredData = data.filter((item) =>
        item.name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleDelete = async (name: string) => {
        try {
            await deleteItem(name);
            toast({ title: 'Deleted', description: `${doctype} "${name}" deleted.` });
            if (selectedDocName === name) setSelectedDocName(null);
        } catch {
            toast({ title: 'Error', description: 'Failed to delete', variant: 'destructive' });
        }
    };

    const toggleSelectItem = (name: string, e: React.MouseEvent) => {
        e.stopPropagation();
        const newSelected = new Set(selectedItems);
        if (newSelected.has(name)) newSelected.delete(name);
        else newSelected.add(name);
        setSelectedItems(newSelected);
    };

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

    return (
        <div className="flex-1 space-y-4 p-8 pt-6 bg-background">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight">{doctype}</h2>
                    <p className="text-muted-foreground">Manage your {doctype.toLowerCase()} records here.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {!readOnly && selectedItems.size > 0 && (
                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button variant="destructive">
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
                            className="h-9"
                            onClick={() => action.onClick(selectedNames)}
                        >
                            {action.label}
                        </Button>
                    ))}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" className="h-9" disabled={!meta}>
                                <Download className="mr-2 h-4 w-4" />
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
                            className="h-9"
                            onClick={() => navigate('/doctype/Data Import/new', { state: { referenceDoctype: doctype } })}
                        >
                            <Upload className="mr-2 h-4 w-4" />
                            Import
                        </Button>
                    ) : null}
                    {!readOnly && (
                        <Button onClick={handleNewDoc} className="h-9">
                            <PlusCircle className="mr-2 h-4 w-4" />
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
                                                ? 'bg-background text-foreground shadow-sm hover:bg-background'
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
            ) : (
                <Card>
                    <CardHeader className="px-7">
                        <CardTitle>{doctype} List</CardTitle>
                        <CardDescription>View and manage your {doctype.toLowerCase()} records.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        {/* List Table Toolbar */}
                        <div className="flex items-center justify-between mb-4">
                            <Input
                                placeholder={`Filter ${doctype.toLowerCase()}...`}
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="h-8 w-[150px] lg:w-[250px]"
                            />
                            <div className="flex items-center space-x-2">
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="outline" size="sm" className="ml-auto hidden h-8 lg:flex">
                                            <SlidersHorizontal className="mr-2 h-4 w-4" />
                                            View
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-[150px]">
                                        {columns.map((col) => (
                                            <DropdownMenuCheckboxItem
                                                key={col}
                                                className="capitalize"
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
                                <Button variant="outline" size="sm" className="h-8" onClick={refresh} disabled={isLoading}>
                                    ↻ Refresh
                                </Button>
                            </div>
                        </div>

                        {/* Table */}
                        <div className="rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow className="bg-muted/50 hover:bg-muted/50 border-b">
                                        <TableHead className="w-[30px]"></TableHead>
                                        <TableHead className="w-[40px] px-0">
                                            <input
                                                type="checkbox"
                                                className="rounded border-input text-primary focus:ring-primary"
                                                checked={selectedItems.size === filteredData.length && filteredData.length > 0}
                                                onChange={(e) => {
                                                    if (e.target.checked) setSelectedItems(new Set(filteredData.map(d => d.name)));
                                                    else setSelectedItems(new Set());
                                                }}
                                            />
                                        </TableHead>
                                        <TableHead className="text-sm font-medium text-muted-foreground">Name</TableHead>
                                        {visibleColumns.filter(c => c !== 'docstatus').map((col) => (
                                            <TableHead key={col} className="text-sm font-medium text-muted-foreground whitespace-nowrap">
                                                {columnLabel(meta, col)}
                                            </TableHead>
                                        ))}
                                        {!hasStatusColumn && (
                                            <TableHead className="text-sm font-medium text-muted-foreground">Status</TableHead>
                                        )}
                                        <TableHead className="w-[50px]"></TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {isLoading ? (
                                        <TableRow>
                                            <TableCell colSpan={visibleColumns.length + 4} className="h-24 text-center">
                                                Loading...
                                            </TableCell>
                                        </TableRow>
                                    ) : filteredData.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={visibleColumns.length + 4} className="h-24 text-center">
                                                No results.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        filteredData.map((item) => (
                                            <TableRow
                                                key={item.name}
                                                className="cursor-pointer transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted group"
                                                onClick={() => handleRowClick(item.name)}
                                            >
                                                <TableCell className="w-[30px] pl-3 pr-1 py-cell text-muted-foreground/30 group-hover:text-muted-foreground/60 transition-colors">
                                                    <GripVertical className="h-4 w-4" />
                                                </TableCell>
                                                <TableCell className="px-0 py-cell" onClick={(e) => e.stopPropagation()}>
                                                    <input
                                                        type="checkbox"
                                                        className="rounded border-input text-primary focus:ring-primary"
                                                        checked={selectedItems.has(item.name)}
                                                        onChange={() => {}}
                                                        onClick={(e) => toggleSelectItem(item.name, e)}
                                                    />
                                                </TableCell>
                                                <TableCell className="font-medium text-foreground py-cell">{item.name}</TableCell>
                                                {visibleColumns.filter(c => c !== 'docstatus').map((col) => (
                                                    <TableCell key={col} className="py-cell">
                                                        {formatCellValue(item[col], col, fieldByName.get(col))}
                                                    </TableCell>
                                                ))}
                                                {!hasStatusColumn && (
                                                    <TableCell className="py-cell">
                                                        <DocstatusBadge docstatus={item.docstatus} />
                                                    </TableCell>
                                                )}
                                                <TableCell className="py-cell" onClick={(e) => e.stopPropagation()}>
                                                    {(!readOnly || rowActions.length > 0) && (
                                                        <DropdownMenu>
                                                            <DropdownMenuTrigger asChild>
                                                                <Button
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    aria-label={`Actions for ${item.name}`}
                                                                    className="h-8 w-8 p-0 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity"
                                                                >
                                                                    <MoreHorizontal className="h-4 w-4" />
                                                                </Button>
                                                            </DropdownMenuTrigger>
                                                            <DropdownMenuContent align="end">
                                                                {rowActions.map((action, index) => (
                                                                    <DropdownMenuItem
                                                                        key={`row-${action.label}-${index}`}
                                                                        onClick={() => action.onClick(item.name)}
                                                                    >
                                                                        {action.label}
                                                                    </DropdownMenuItem>
                                                                ))}
                                                                {!readOnly && (
                                                                    <AlertDialog>
                                                                        <AlertDialogTrigger asChild>
                                                                            <DropdownMenuCheckboxItem className="text-destructive focus:bg-destructive/10 focus:text-destructive" onSelect={(e) => e.preventDefault()}>
                                                                                Delete
                                                                            </DropdownMenuCheckboxItem>
                                                                        </AlertDialogTrigger>
                                                                        <AlertDialogContent>
                                                                            <AlertDialogHeader>
                                                                                <AlertDialogTitle>Delete {item.name}?</AlertDialogTitle>
                                                                            </AlertDialogHeader>
                                                                            <AlertDialogFooter>
                                                                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                                                <AlertDialogAction onClick={() => handleDelete(item.name)}>Delete</AlertDialogAction>
                                                                            </AlertDialogFooter>
                                                                        </AlertDialogContent>
                                                                    </AlertDialog>
                                                                )}
                                                            </DropdownMenuContent>
                                                        </DropdownMenu>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        </div>

                        {/* Pagination Footer */}
                        <div className="flex items-center justify-between pt-4">
                            <div className="flex-1 text-sm text-muted-foreground">
                                {selectedItems.size} of {filteredData.length} row(s) selected.
                            </div>
                            <div className="flex items-center space-x-6 lg:space-x-8">
                                <div className="flex items-center space-x-2">
                                    <p className="text-sm font-medium">Rows per page</p>
                                    <span className="text-sm font-medium border rounded-md px-2 py-1 bg-muted/50">{pageSize}</span>
                                </div>
                                <div className="flex w-[100px] items-center justify-center text-sm font-medium">
                                    Page {page} of {totalPages || 1}
                                </div>
                                <div className="flex items-center space-x-2">
                                    <Button
                                        variant="outline"
                                        className="h-8 w-8 p-0"
                                        onClick={() => goToPage(page - 1)}
                                        disabled={page <= 1}
                                    >
                                        <span className="sr-only">Go to previous page</span>
                                        <ChevronLeft className="h-4 w-4" />
                                    </Button>
                                    <Button
                                        variant="outline"
                                        className="h-8 w-8 p-0"
                                        onClick={() => goToPage(page + 1)}
                                        disabled={totalPages !== null ? page >= totalPages : data.length < pageSize}
                                    >
                                        <span className="sr-only">Go to next page</span>
                                        <ChevronRight className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Split View Sheet for Forms */}
            <Sheet open={isSheetOpen} onOpenChange={(open) => !open && setSelectedDocName(null)}>
                <SheetContent side="right" className="w-full sm:max-w-[800px] p-0 overflow-y-auto">
                    <SheetHeader className="px-6 py-4 border-b sticky top-0 bg-background z-10">
                        <SheetTitle className="text-xl">
                            {selectedDocName === 'new' ? `New ${doctype}` : selectedDocName}
                        </SheetTitle>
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

function formatCellValue(value: Document[string], column: string, df?: DocField): string {
    if (value === null || value === undefined || value === '') return '-';
    if (column === 'creation' || column === 'modified' || df?.fieldtype === 'Date' || df?.fieldtype === 'Datetime') {
        return formatDate(value);
    }
    // Frappe sends Check fields as 0/1 integers, never JS booleans — without the fieldtype these
    // rendered as a bare "0"/"1", which reads as a quantity rather than a yes/no.
    if (df?.fieldtype === 'Check') return value ? 'Yes' : 'No';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return String(value);
}

export default SmartList;
