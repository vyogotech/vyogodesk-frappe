import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useListController } from '../../hooks/useListController';
import {
    useDocTypeDefaultView,
    useDocTypeList,
    useListBulkActions,
    useListRowActions,
} from '../../hooks/useRegistry';
import { ExtensionErrorBoundary } from '../../core/registry/ExtensionErrorBoundary';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../../components/ui/sheet';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { ChevronLeft, ChevronRight, SlidersHorizontal, PlusCircle, GripVertical, MoreHorizontal, Download, Upload } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { formatDate } from '../../lib/format/formatDate';
import { exportList } from '../../lib/export';
import { resolveListColumns, type ListViewSettings } from '../../lib/listColumns';
import { getFrappeClient } from '../../lib/api/client';
import type { Document, DocTypeMeta, DocField } from '../../core/types';
import SmartForm from '../forms/SmartForm';
import { SingleDocType } from '../single';

/**
 * SmartList - SMVC-based dynamic list component
 */
const SmartList: React.FC = () => {
    const { doctype } = useParams<{ doctype: string }>();
    const navigate = useNavigate();

    const CustomList = useDocTypeList(doctype);
    const defaultView = useDocTypeDefaultView(doctype);

    if (CustomList) {
        return (
            <ExtensionErrorBoundary extensionName={doctype!}>
                <CustomList doctype={doctype!} />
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

    return <DefaultList doctype={doctype!} readOnly={defaultView === 'readonly'} />;
};

/** Desk-style docstatus label + glyph; colour comes from the shared docstatusTone mapping. */
const DOCSTATUS_DISPLAY: Record<0 | 1 | 2, { glyph: string; label: string }> = {
    0: { glyph: '☼', label: 'Draft' },
    1: { glyph: '✓', label: 'Submitted' },
    2: { glyph: '×', label: 'Cancelled' },
};

const DocstatusBadge: React.FC<{ docstatus?: 0 | 1 | 2 }> = ({ docstatus }) => {
    const { glyph, label } = DOCSTATUS_DISPLAY[docstatus ?? 0];
    return (
        <StatusBadge tone={docstatusTone(docstatus)}>
            <span className="mr-1.5 text-[10px]">{glyph}</span> {label}
        </StatusBadge>
    );
};

interface DefaultListProps {
    doctype: string;
    readOnly?: boolean;
}

const DefaultList: React.FC<DefaultListProps> = ({ doctype, readOnly = false }) => {
    const navigate = useNavigate();
    const { toast } = useToast();
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
    const selectedNames = React.useMemo(() => Array.from(selectedItems), [selectedItems]);
    const bulkActions = useListBulkActions(doctype);
    const rowActions = useListRowActions(doctype);
    
    // Sheet State (JIRA-style split view)
    const [selectedDocName, setSelectedDocName] = useState<string | null>(null);

    const {
        data,
        total,
        page,
        pageSize,
        isLoading,
        error,
        meta,
        refresh,
        goToPage,
        deleteItem,
        deleteItems,
    } = useListController({ doctype });

    React.useEffect(() => {
        // Reset selected document (close sheet) when navigating between different list views
        setSelectedDocName(null);
    }, [doctype]);

    // Ordering half of List View Settings (the selection half already rides along on meta's
    // in_list_view flags — see lib/listColumns.ts). Absent settings return {}, which is fine.
    const [listSettings, setListSettings] = useState<ListViewSettings | null>(null);
    React.useEffect(() => {
        let cancelled = false;
        getFrappeClient()
            .call<ListViewSettings>('frappe.desk.listview.get_list_settings', { doctype })
            .then((s) => !cancelled && setListSettings(s ?? null))
            .catch(() => !cancelled && setListSettings(null));
        return () => {
            cancelled = true;
        };
    }, [doctype]);

    const columns = React.useMemo(() => resolveListColumns(meta, listSettings), [meta, listSettings]);

    // Derived from `columns`, NOT captured once by useState — `meta` is null on first render, so
    // seeding this from useState's initializer froze it at the pre-meta value forever and the
    // table rendered only its two hardcoded columns (ID and Status) no matter what the doctype
    // declared. `null` means ""user hasn't customised the picker yet, show everything".
    const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
    React.useEffect(() => {
        // A different doctype's hidden set is meaningless here.
        setHiddenColumns(new Set());
    }, [doctype]);
    const visibleColumns = React.useMemo(
        () => columns.filter((c) => !hiddenColumns.has(c)),
        [columns, hiddenColumns]
    );

    const fieldByName = React.useMemo(
        () => new Map((meta?.fields ?? []).map((f) => [f.fieldname, f])),
        [meta]
    );

    // The DocType's own `status` field (Sales Invoice: "Unpaid"/"Paid"/"Overdue") is strictly more
    // informative than the docstatus badge, and rendering both produced two adjacent columns both
    // headed "Status". Show the real field when it exists, fall back to the badge when it doesn't.
    const hasStatusColumn = visibleColumns.includes('status');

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

    const handleRowClick = (name: string) => {
        setSelectedDocName(name); // Open in sheet instead of navigating
    };

    const handleNewDoc = () => {
        setSelectedDocName('new'); // Open 'new' form in sheet
    };

    const handleDelete = async (name: string) => {
        try {
            await deleteItem(name);
            toast({ title: 'Deleted', description: `${doctype} "${name}" deleted.` });
            if (selectedDocName === name) setSelectedDocName(null);
        } catch (error) {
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
        } catch (error) {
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
        } catch (error) {
            toast({ title: 'Error', description: 'Failed to export records', variant: 'destructive' });
        }
    };

    const totalPages = total !== null ? Math.ceil(total / pageSize) : null;
    const isSheetOpen = selectedDocName !== null;
    const visibleBulkActions = selectedNames.length > 0
        ? bulkActions.filter((action) => (action.condition ? action.condition(selectedNames) : true))
        : [];

    return (
        <div className="flex-1 space-y-4 p-8 pt-6 bg-background">
            {/* Header */}
            <div className="flex items-center justify-between space-y-2">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight">{doctype}</h2>
                    <p className="text-muted-foreground">Manage your {doctype.toLowerCase()} records here.</p>
                </div>
                <div className="flex items-center space-x-2">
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

            {/* List Layout with Tabs and Toolbar */}
            <Tabs defaultValue="all" className="space-y-4">
                <div className="flex items-center justify-between">
                    <TabsList>
                        <TabsTrigger value="all">All Records</TabsTrigger>
                        <TabsTrigger value="drafts" disabled>Drafts</TabsTrigger>
                        <TabsTrigger value="submitted" disabled>Submitted</TabsTrigger>
                    </TabsList>
                </div>

                <TabsContent value="all" className="space-y-4 border-none p-0 outline-none">
                    <Card>
                        <CardHeader className="px-7">
                            <CardTitle>{doctype} List</CardTitle>
                            <CardDescription>View and manage your {doctype.toLowerCase()} records.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            {/* Toolbar */}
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
                </TabsContent>
            </Tabs>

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
