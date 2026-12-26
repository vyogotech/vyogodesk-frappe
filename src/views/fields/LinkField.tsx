import React, { useState, useEffect, useCallback } from 'react';
import { Check, ChevronsUpDown, ExternalLink, Plus, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import {
    Command,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
} from '../../components/ui/command';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '../../components/ui/popover';
import { useOptionalFormDraft } from '../../store/formStore';
import type { FieldRendererProps, LinkOption } from '../../core/types';
import { getFrappeClient } from '../../lib/api/client';
import { getPermissionSession, resolveListPermissions } from '../../lib/perm/evaluate';
import { useDebounce } from '../../hooks/useDebounce';
import { QuickEntryDialog } from '../forms/QuickEntryDialog';

/** Cache `can_create` checks per target DocType to avoid repeating `getdoctype` on every open. */
const canCreateCache = new Map<string, boolean>();

/** Test helper to clear the cached create-permission lookup between test cases. */
export function __resetLinkCanCreateCache(): void {
    canCreateCache.clear();
}

export interface LinkFieldProps extends FieldRendererProps<string> {
    /** Compact 32px variant for dense toolbars and report filter bars. */
    compact?: boolean;
    /** Hide the external "Open <DocType>" icon button (e.g. inside report filter bars). */
    hideOpenLink?: boolean;
    /** Custom placeholder override (defaults to `Select <label>...`). */
    placeholder?: string;
}

export const LinkField: React.FC<LinkFieldProps> = ({
    field,
    value,
    onChange,
    disabled,
    error,
    doc,
    compact = false,
    hideOpenLink = false,
    placeholder,
}) => {
    const formDraft = useOptionalFormDraft();
    const [open, setOpen] = useState(false);
    const [options, setOptions] = useState<LinkOption[]>([]);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(false);
    const [canCreate, setCanCreate] = useState(true);
    const [createDialogOpen, setCreateDialogOpen] = useState(false);
    const [pendingCreateName, setPendingCreateName] = useState('');

    const isDisabled = Boolean(disabled || field.read_only);
    const debouncedSearch = useDebounce(search, 300);

    const getTargetDocType = useCallback((): string | null => {
        if (field.fieldtype === 'Dynamic Link') {
            const docContext = doc ?? formDraft;
            if (!field.options || !docContext) return null;
            const resolved = docContext[field.options];
            return typeof resolved === 'string' && resolved.trim() ? resolved.trim() : null;
        }
        return typeof field.options === 'string' && field.options.trim() ? field.options.trim() : null;
    }, [field.fieldtype, field.options, doc, formDraft]);

    const targetDocType = getTargetDocType();

    // Check `frappe.model.can_create(doctype)` semantics (matching Desk's link.js:497):
    // single DocTypes and DocTypes where explicit docperms grant zero `create` permissions
    // hide the "Create a new <DocType>" action.
    useEffect(() => {
        if (!open || !targetDocType || field.only_select || isDisabled) return;

        const session = getPermissionSession();
        const cacheKey = `${targetDocType}::${session.user ?? ''}::${session.userRoles.join(',')}`;
        const cached = canCreateCache.get(cacheKey);
        if (cached !== undefined) {
            setCanCreate(cached);
            return;
        }

        let cancelled = false;
        getFrappeClient()
            .getMeta(targetDocType)
            .then(({ meta, docperms }) => {
                if (cancelled) return;
                const isSingle = Boolean(meta?.issingle);
                const cannotCreate = Boolean(meta?.in_create);
                const hasExplicitPerms = Array.isArray(docperms) && docperms.length > 0;
                const roleScoped =
                    session.userRoles.length > 0
                        ? resolveListPermissions({ meta, docperms: docperms ?? [], ...session }).canCreate
                        : !isSingle &&
                          !cannotCreate &&
                          (!hasExplicitPerms || docperms.some((p) => p.create === 1));
                canCreateCache.set(cacheKey, roleScoped);
                setCanCreate(roleScoped);
            })
            .catch(() => {
                if (!cancelled) setCanCreate(true);
            });

        return () => {
            cancelled = true;
        };
    }, [open, targetDocType, field.only_select, isDisabled]);

    const fetchOptions = useCallback(
        async (txt: string) => {
            if (!targetDocType) {
                return;
            }

            setLoading(true);
            try {
                const docContext = doc ?? formDraft;
                let resolvedFilters: unknown = field.link_filters;
                let resolvedQuery: string | undefined;

                if (typeof field.link_filters === 'function') {
                    const queryFn = field.link_filters as (
                        doc: unknown,
                        cdt?: string,
                        cdn?: string
                    ) => unknown;
                    const result = queryFn(
                        docContext,
                        typeof docContext?.doctype === 'string' ? docContext.doctype : undefined,
                        typeof docContext?.name === 'string' ? docContext.name : undefined
                    );
                    if (result && typeof result === 'object' && !Array.isArray(result)) {
                        const obj = result as { filters?: unknown; query?: unknown };
                        if ('filters' in obj || 'query' in obj) {
                            resolvedFilters = obj.filters;
                            if (typeof obj.query === 'string' && obj.query.trim()) {
                                resolvedQuery = obj.query.trim();
                            }
                        } else {
                            resolvedFilters = result;
                        }
                    } else {
                        resolvedFilters = result;
                    }
                } else if (
                    field.link_filters &&
                    typeof field.link_filters === 'object' &&
                    !Array.isArray(field.link_filters)
                ) {
                    const obj = field.link_filters as { filters?: unknown; query?: unknown };
                    if ('filters' in obj || 'query' in obj) {
                        resolvedFilters = obj.filters;
                        if (typeof obj.query === 'string' && obj.query.trim()) {
                            resolvedQuery = obj.query.trim();
                        }
                    }
                }

                const ignoreUserPermissions = Boolean(field.ignore_user_permissions);
                const results = await getFrappeClient().searchLink({
                    doctype: targetDocType,
                    txt,
                    filters: resolvedFilters,
                    ...(resolvedQuery ? { query: resolvedQuery } : {}),
                    ...(ignoreUserPermissions ? { ignoreUserPermissions: true } : {}),
                });
                const parsed: LinkOption[] = (Array.isArray(results) ? results : []).map((item) => ({
                    value: String(item.value ?? ''),
                    label: item.label ? String(item.label) : undefined,
                    description: item.description ? String(item.description) : undefined,
                }));
                setOptions(parsed);
            } catch (err) {
                console.error('Failed to fetch link options:', err);
                setOptions([]);
            } finally {
                setLoading(false);
            }
        },
        [targetDocType, field.link_filters, field.ignore_user_permissions, doc, formDraft]
    );

    useEffect(() => {
        if (open) {
            void fetchOptions(debouncedSearch);
        }
    }, [open, debouncedSearch, fetchOptions]);

    const showCreateOption = Boolean(!isDisabled && targetDocType && !field.only_select && canCreate);

    const handleOpenChange = (nextOpen: boolean) => {
        setOpen(nextOpen);
        if (!nextOpen) {
            setSearch('');
        }
    };

    const handleOpenCreate = () => {
        setPendingCreateName(search.trim());
        handleOpenChange(false);
        setCreateDialogOpen(true);
    };

    const handleCreated = (createdDoc: { name: string }) => {
        if (createdDoc?.name) {
            onChange(createdDoc.name);
        }
        setSearch('');
        setPendingCreateName('');
    };

    return (
        <div className="flex min-w-0 items-center gap-1">
            <Popover open={open} onOpenChange={handleOpenChange}>
                <PopoverTrigger asChild>
                    <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={open}
                        aria-label={field.label || field.fieldname}
                        title={
                            value
                                ? `${field.label || field.fieldname}: ${value}`
                                : field.label || field.fieldname
                        }
                        className={cn(
                            'w-full flex-1 justify-between font-normal',
                            compact ? 'h-8 px-2.5 text-xs' : 'h-control',
                            error && 'border-destructive'
                        )}
                        disabled={isDisabled}
                    >
                        {value ? (
                            <span className="truncate">{value}</span>
                        ) : (
                            <span className="truncate text-muted-foreground">
                                {placeholder ??
                                    (compact
                                        ? `${field.label || field.fieldname}${field.reqd ? ' *' : ''}`
                                        : `Select ${field.label || field.fieldname}...`)}
                            </span>
                        )}
                        <ChevronsUpDown
                            className={cn(
                                'shrink-0 opacity-50',
                                compact ? 'ml-1.5 size-3.5' : 'ml-2 size-4'
                            )}
                        />
                    </Button>
                </PopoverTrigger>
                <PopoverContent
                    className="w-[--radix-popover-trigger-width] min-w-[240px] p-0"
                    align="start"
                >
                    <Command shouldFilter={false}>
                        <CommandInput
                            placeholder={`Search ${targetDocType || field.label || field.fieldname}...`}
                            value={search}
                            onValueChange={setSearch}
                        />
                        <CommandList>
                            {loading && (
                                <div className="py-6 text-center text-sm text-muted-foreground">
                                    Loading...
                                </div>
                            )}
                            {!loading && options.length === 0 && (
                                <div className="py-6 text-center text-sm text-muted-foreground">
                                    No results found.
                                </div>
                            )}
                            {!loading && options.length > 0 && (
                                <CommandGroup>
                                    {options.map((option) => (
                                        <CommandItem
                                            key={option.value}
                                            value={option.value.toLowerCase()}
                                            onSelect={() => {
                                                // Always set — clicking the already-selected option must not
                                                // clear it (prevents wiping pre-filled values like Company).
                                                onChange(option.value);
                                                handleOpenChange(false);
                                            }}
                                        >
                                            <Check
                                                className={cn(
                                                    'mr-2 size-4 shrink-0',
                                                    value === option.value ? 'opacity-100' : 'opacity-0'
                                                )}
                                            />
                                            <div className="flex min-w-0 flex-col">
                                                <span className="truncate">
                                                    {option.label || option.value}
                                                </span>
                                                {option.description && (
                                                    <span className="truncate text-xs text-muted-foreground">
                                                        {option.description}
                                                    </span>
                                                )}
                                            </div>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            )}
                            {showCreateOption && (
                                <>
                                    <CommandSeparator />
                                    <CommandGroup>
                                        <CommandItem
                                            value="__create_new__link_option"
                                            onSelect={handleOpenCreate}
                                            className="font-medium text-primary"
                                        >
                                            <Plus className="mr-2 size-4 shrink-0" />
                                            <span className="truncate">
                                                Create a new {targetDocType}
                                                {search.trim() ? ` "${search.trim()}"` : ''}
                                            </span>
                                        </CommandItem>
                                    </CommandGroup>
                                </>
                            )}
                        </CommandList>
                    </Command>
                </PopoverContent>
            </Popover>

            {!isDisabled && value && (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Clear ${field.label || field.fieldname}`}
                    title="Clear link"
                    onClick={() => onChange('')}
                    className={cn(
                        'shrink-0 text-muted-foreground hover:text-foreground',
                        compact ? 'size-7' : 'h-control w-8'
                    )}
                >
                    <X className="size-3.5" />
                </Button>
            )}

            {!hideOpenLink && value && targetDocType && (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    asChild
                    className="h-control w-8 shrink-0 text-muted-foreground hover:text-foreground"
                >
                    <a
                        href={`/doctype/${encodeURIComponent(targetDocType)}/${encodeURIComponent(value)}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${targetDocType} ${value}`}
                        title={`Open ${targetDocType}`}
                    >
                        <ExternalLink className="size-3.5" />
                    </a>
                </Button>
            )}

            {targetDocType && (
                <QuickEntryDialog
                    doctype={targetDocType}
                    open={createDialogOpen}
                    onOpenChange={setCreateDialogOpen}
                    initialName={pendingCreateName}
                    onCreated={handleCreated}
                />
            )}
        </div>
    );
};
