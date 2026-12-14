
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    CommandDialog,
    CommandInput,
    CommandList,
    CommandEmpty,
    CommandGroup,
    CommandItem,
    CommandShortcut,
} from './ui/command';
import { useWorkspaces } from '../hooks/useWorkspaces';
import { getFrappeApp } from '../lib/frappe';
import { useCommand } from '../contexts/CommandContext';
import { useDebounce } from '../hooks/useDebounce';
import { useExtensionCommands } from '../hooks/useRegistry';
import type { Command } from '../core/registry/CommandRegistry';
import { PageRegistry } from '../core/registry/PageRegistry';
import { resolveLucideIcon } from '../lib/icons';
import {
    FileText,
    LayoutDashboard,
    Settings,
    Box,
    Search,
    Loader2,
    Plus,
    Terminal
} from 'lucide-react';

interface DocTypeSummary {
    name: string;
    module?: string;
}

interface GlobalSearchRow {
    doctype?: string;
    name?: string;
    title?: string;
    content?: string;
    route?: string;
    value?: string;
    description?: string;
}

interface SearchResult {
    value: string;
    description: string;
    route?: string;
    doctype?: string;
    name?: string;
}

interface GroupedResults {
    workspaces: SearchResult[];
    doctypes: SearchResult[];
    documents: SearchResult[];
}

export function CommandPalette() {
    const { open, setOpen } = useCommand();
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebounce(search, 300);
    const [groupedResults, setGroupedResults] = useState<GroupedResults>({ workspaces: [], doctypes: [], documents: [] });
    const [loading, setLoading] = useState(false);

    // Local cache for DocTypes to show when search is empty
    const [doctypes, setDoctypes] = useState<string[]>([]);

    const navigate = useNavigate();
    const { workspaces } = useWorkspaces();
    const frappe = getFrappeApp();
    const extensionCommands = useExtensionCommands();

    const groupedExtensionCommands = useMemo(() => {
        const query = search.trim().toLowerCase();
        const filtered = query
            ? extensionCommands.filter(
                  (cmd) =>
                      cmd.label.toLowerCase().includes(query) ||
                      (cmd.group ?? 'Actions').toLowerCase().includes(query)
              )
            : extensionCommands;

        const groups = new Map<string, Command[]>();
        for (const cmd of filtered) {
            const groupName = cmd.group ?? 'Actions';
            const list = groups.get(groupName) ?? [];
            list.push(cmd);
            groups.set(groupName, list);
        }
        return Array.from(groups.entries());
    }, [extensionCommands, search]);

    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || e.key === '/') {
                if (
                    (e.target instanceof HTMLElement && e.target.isContentEditable) ||
                    e.target instanceof HTMLInputElement ||
                    e.target instanceof HTMLTextAreaElement ||
                    e.target instanceof HTMLSelectElement
                ) {
                    return;
                }

                e.preventDefault();
                setOpen((open: boolean) => !open);
            }
        };

        document.addEventListener('keydown', down);

        // Initial fetch for "recent" or "common" doctypes
        fetchDocTypes();

        return () => document.removeEventListener('keydown', down);
    }, [setOpen]);

    // Perform global search when debounced term changes
    useEffect(() => {
        if (debouncedSearch) {
            performGlobalSearch(debouncedSearch);
        } else {
            setGroupedResults({ workspaces: [], doctypes: [], documents: [] });
        }
    }, [debouncedSearch]);

    const fetchDocTypes = async () => {
        try {
            const response = await frappe.call('frappe.client.get_list', {
                doctype: 'DocType',
                filters: { istable: 0 },
                fields: ['name', 'module'],
                limit_page_length: 10,
                order_by: 'modified desc'
            });

            if (response && Array.isArray(response.message)) {
                setDoctypes((response.message as DocTypeSummary[]).map((d) => d.name));
            }
        } catch (e) {
            console.error('Failed to fetch DocTypes', e);
        }
    };

    const performGlobalSearch = async (txt: string) => {
        setLoading(true);
        console.log('Performing global search for:', txt);
        
        try {
            const lowerTxt = txt.toLowerCase();
            
            // 1. Workspaces (Client-side)
            const matchedWorkspaces = (workspaces || [])
                .filter(ws => ws.label.toLowerCase().includes(lowerTxt) || ws.name.toLowerCase().includes(lowerTxt))
                .map(ws => ({
                    value: ws.label,
                    description: 'Workspace',
                    route: `/workspace/${encodeURIComponent(ws.name)}`
                }));

            // Prepare parallel remote calls
            const [docTypeResponse, globalSearchResponse] = await Promise.all([
                // 2. DocTypes (Remote)
                frappe.call<{ message?: DocTypeSummary[] }>('frappe.client.get_list', {
                    doctype: 'DocType',
                    filters: [['name', 'like', `%${txt}%`], ['istable', '=', 0]],
                    fields: ['name', 'module'],
                    limit_page_length: 5
                }).catch((e): { message: DocTypeSummary[] } => {
                    console.error('DocType search failed', e);
                    return { message: [] };
                }),
                
                // 3. Global Documents (Remote — real Frappe v15/v16/v17 whitelisted endpoint)
                frappe.call<{ results?: GlobalSearchRow[]; message?: GlobalSearchRow[] } | GlobalSearchRow[]>(
                    'frappe.utils.global_search.search',
                    {
                        text: txt,
                        start: 0,
                        limit: 15,
                    }
                ).catch((e): { results?: GlobalSearchRow[]; message?: GlobalSearchRow[] } => {
                    console.error('Global search failed', e);
                    return { message: [] };
                })
            ]);

            // Process DocTypes
            const matchedDocTypes: SearchResult[] = [];
            if (docTypeResponse && Array.isArray(docTypeResponse.message)) {
                docTypeResponse.message.forEach((d) => {
                    const encodedName = encodeURIComponent(d.name);
                    matchedDocTypes.push({
                        value: `${d.name} List`,
                        description: `DocType in ${d.module ?? ''}`,
                        route: `/doctype/${encodedName}`,
                        doctype: 'DocType',
                        name: d.name
                    });
                    matchedDocTypes.push({
                        value: `New ${d.name}`,
                        description: `Create a new ${d.name}`,
                        route: `/doctype/${encodedName}/new`,
                        doctype: 'DocType',
                        name: d.name
                    });
                });
            }

            // Process Global Documents
            const rawDocs: GlobalSearchRow[] = Array.isArray(globalSearchResponse)
                ? globalSearchResponse
                : Array.isArray(globalSearchResponse?.message)
                  ? globalSearchResponse.message
                  : Array.isArray(globalSearchResponse?.results)
                    ? globalSearchResponse.results
                    : [];

            const matchedDocuments: SearchResult[] = rawDocs
                .filter((row) => Boolean(row && (row.name || row.value || row.title)))
                .map((row) => {
                    const dt = row.doctype;
                    const dn = row.name;
                    const displayValue = row.title || row.value || dn || '';
                    const displayDesc =
                        row.description ||
                        (dt && dn && displayValue !== dn ? `${dt} · ${dn}` : dt || '');
                    const route =
                        row.route ||
                        (dt && dn ? `/doctype/${encodeURIComponent(dt)}/${encodeURIComponent(dn)}` : undefined);
                    return {
                        value: displayValue,
                        description: displayDesc,
                        route,
                        doctype: dt,
                        name: dn,
                    };
                });

            setGroupedResults({
                workspaces: matchedWorkspaces,
                doctypes: matchedDocTypes,
                documents: matchedDocuments
            });

        } catch (e) {
            console.error('Search failed', e);
            setGroupedResults({ workspaces: [], doctypes: [], documents: [] });
        } finally {
            setLoading(false);
        }
    };

    const runCommand = (command: () => void) => {
        setOpen(false);
        command();
    };

    const handleSelect = (result: SearchResult) => {
        runCommand(() => {
            if (result.route) {
                // Convert Frappe route to our route
                // e.g. /app/customer/CUST-001 -> /doctype/Customer/CUST-001
                const parts = result.route.split('/');
                if (parts.length >= 3 && parts[1] === 'app') {
                    // parts: ['', 'app', 'doctype', 'name']
                    const segment = parts[2];
                    const name = parts[3];
                    if (segment === 'dashboard-view') {
                        navigate(name ? `/dashboard/${encodeURIComponent(name)}` : '/dashboard');
                    } else if ((segment === 'query-report' || segment === 'report') && name) {
                        navigate(`/reports/${encodeURIComponent(name)}`);
                    } else if (!name && PageRegistry.hasExplicit(segment)) {
                        navigate(`/page/${encodeURIComponent(segment)}`);
                    } else if (name) {
                        navigate(`/doctype/${encodeURIComponent(segment)}/${encodeURIComponent(name)}`);
                    } else {
                        navigate(`/doctype/${encodeURIComponent(segment)}`);
                    }
                } else {
                    // Fallback
                    navigate(result.route);
                }
            } else if (result.doctype === 'Report' && result.name) {
                navigate(`/reports/${encodeURIComponent(result.name)}`);
            } else if (result.doctype === 'Page' && result.name) {
                if (PageRegistry.has(result.name)) {
                    navigate(`/page/${encodeURIComponent(result.name)}`);
                }
            } else if (result.doctype && result.name) {
                navigate(`/doctype/${encodeURIComponent(result.doctype)}/${encodeURIComponent(result.name)}`);
            }
        });
    };

    const renderExtensionGroups = () =>
        groupedExtensionCommands.map(([groupName, commands]) => (
            <CommandGroup key={`ext-group-${groupName}`} heading={groupName}>
                {commands.map((cmd, idx) => {
                    const Icon = cmd.icon ? resolveLucideIcon(cmd.icon, Terminal) : Terminal;
                    return (
                        <CommandItem
                            key={`ext-cmd-${groupName}-${cmd.label}-${idx}`}
                            value={`ext-${groupName}-${cmd.label}`}
                            onSelect={() => runCommand(cmd.onRun)}
                        >
                            <Icon className="mr-2 h-4 w-4" />
                            <span>{cmd.label}</span>
                            {cmd.shortcut && <CommandShortcut>{cmd.shortcut}</CommandShortcut>}
                        </CommandItem>
                    );
                })}
            </CommandGroup>
        ));

    return (
        <CommandDialog open={open} onOpenChange={setOpen} shouldFilter={false}>
            <CommandInput
                placeholder="Search anything..."
                value={search}
                onValueChange={setSearch}
            />
            <CommandList>
                {loading && <div className="p-4 text-center text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin inline mr-2" />Searching...</div>}

                {!loading && search === '' && (
                    <>
                        <CommandGroup heading="Quick Links">
                            <CommandItem onSelect={() => runCommand(() => navigate('/'))}>
                                <LayoutDashboard className="mr-2 h-4 w-4" />
                                <span>Dashboard</span>
                            </CommandItem>
                            <CommandItem onSelect={() => runCommand(() => navigate('/workspace/Settings'))}>
                                <Settings className="mr-2 h-4 w-4" />
                                <span>Settings</span>
                            </CommandItem>
                        </CommandGroup>

                        {renderExtensionGroups()}

                        {workspaces && workspaces.length > 0 && (
                            <CommandGroup heading="Workspaces">
                                {workspaces.map((ws) => (
                                    <CommandItem
                                        key={ws.name}
                                        onSelect={() => runCommand(() => navigate(`/workspace/${ws.name}`))}
                                    >
                                        <Box className="mr-2 h-4 w-4" />
                                        <span>{ws.label}</span>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        )}

                        <CommandGroup heading="Recent DocTypes">
                            {doctypes.map(dt => (
                                <CommandItem
                                    key={dt}
                                    onSelect={() => runCommand(() => navigate(`/doctype/${dt}`))}
                                >
                                    <FileText className="mr-2 h-4 w-4" />
                                    <span>{dt}</span>
                                    <CommandShortcut>List</CommandShortcut>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </>
                )}

                {!loading && search !== '' &&
                 groupedResults.workspaces.length === 0 &&
                 groupedResults.doctypes.length === 0 &&
                 groupedResults.documents.length === 0 &&
                 groupedExtensionCommands.length === 0 && (
                    <CommandEmpty>No results found.</CommandEmpty>
                )}

                {!loading && search !== '' && (
                    <>
                        {renderExtensionGroups()}

                        {groupedResults.workspaces.length > 0 && (
                            <CommandGroup heading="Workspaces">
                                {groupedResults.workspaces.map((result, index) => (
                                    <CommandItem
                                        key={`ws-${index}`}
                                        onSelect={() => handleSelect(result)}
                                        value={`ws-${result.value}`}
                                    >
                                        <Box className="mr-2 h-4 w-4 text-muted-foreground" />
                                        <div className="flex flex-col">
                                            <span>{result.value}</span>
                                            {result.description && (
                                                <span className="text-xs text-muted-foreground">{result.description}</span>
                                            )}
                                        </div>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        )}

                        {groupedResults.doctypes.length > 0 && (
                            <CommandGroup heading="DocTypes & Actions">
                                {groupedResults.doctypes.map((result, index) => (
                                    <CommandItem
                                        key={`dt-${index}`}
                                        onSelect={() => handleSelect(result)}
                                        value={`dt-${result.value}`}
                                    >
                                        {result.value.startsWith('New ') ? (
                                            <Plus className="mr-2 h-4 w-4 text-primary" />
                                        ) : (
                                            <FileText className="mr-2 h-4 w-4 text-muted-foreground" />
                                        )}
                                        <div className="flex flex-col">
                                            <span>{result.value}</span>
                                            {result.description && (
                                                <span className="text-xs text-muted-foreground">{result.description}</span>
                                            )}
                                        </div>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        )}

                        {groupedResults.documents.length > 0 && (
                            <CommandGroup heading="Documents">
                                {groupedResults.documents.map((result, index) => (
                                    <CommandItem
                                        key={`doc-${index}`}
                                        onSelect={() => handleSelect(result)}
                                        value={`doc-${result.value}`}
                                    >
                                        <Search className="mr-2 h-4 w-4 text-muted-foreground" />
                                        <div className="flex flex-col">
                                            <span>{result.value}</span>
                                            {result.description && (
                                                <span className="text-xs text-muted-foreground">{result.description}</span>
                                            )}
                                        </div>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        )}
                    </>
                )}

            </CommandList>
        </CommandDialog>
    );
}
