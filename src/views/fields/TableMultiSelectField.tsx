import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { DocField, FieldRendererProps, LinkOption } from '../../core/types';
import { getFrappeClient } from '../../lib/api/client';
import { useDebounce } from '../../hooks/useDebounce';
import { cn } from '../../lib/utils';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
    Command,
    CommandEmpty,
    CommandInput,
    CommandItem,
    CommandList,
} from '../../components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';

const SYSTEM_ROW_KEYS = new Set([
    'name',
    'doctype',
    'parent',
    'parenttype',
    'parentfield',
    'idx',
    'docstatus',
    '__islocal',
    '__unsaved',
    'owner',
    'creation',
    'modified',
    'modified_by',
]);

function extractRowValue(row: Record<string, unknown>, linkFieldname: string | null): string {
    if (linkFieldname && row[linkFieldname] !== undefined && row[linkFieldname] !== null) {
        return String(row[linkFieldname]);
    }
    for (const [key, val] of Object.entries(row)) {
        if (!SYSTEM_ROW_KEYS.has(key) && typeof val === 'string' && val.trim()) {
            return val;
        }
    }
    return '';
}

/**
 * Frappe `Table MultiSelect` field renderer matching Desk's `ControlTableMultiSelect`.
 * Inspects the child DocType's first Link field to display pills and search link options.
 */
export const TableMultiSelectField: React.FC<FieldRendererProps<Record<string, unknown>[]>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
    doc,
}) => {
    const childDocType = field.options;
    const isDisabled = Boolean(disabled || field.read_only);
    const rows = useMemo(() => (Array.isArray(value) ? value : []), [value]);

    const [linkField, setLinkField] = useState<DocField | null>(null);
    const [metaLoading, setMetaLoading] = useState(false);
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [options, setOptions] = useState<LinkOption[]>([]);
    const [searching, setSearching] = useState(false);

    const debouncedSearch = useDebounce(search, 250);

    useEffect(() => {
        if (!childDocType) {
            setLinkField(null);
            return;
        }
        let cancelled = false;
        setMetaLoading(true);
        getFrappeClient()
            .getMeta(childDocType)
            .then(({ meta }) => {
                if (cancelled) return;
                const firstLink =
                    meta.fields.find((f) => f.fieldtype === 'Link' && Boolean(f.options)) ?? null;
                setLinkField(firstLink);
            })
            .catch(() => {
                if (!cancelled) setLinkField(null);
            })
            .finally(() => {
                if (!cancelled) setMetaLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [childDocType]);

    useEffect(() => {
        if (!open || !linkField?.options) return;
        let cancelled = false;
        setSearching(true);
        getFrappeClient()
            .searchLink({ doctype: linkField.options, txt: debouncedSearch })
            .then((results) => {
                if (!cancelled) setOptions(Array.isArray(results) ? results : []);
            })
            .catch(() => {
                if (!cancelled) setOptions([]);
            })
            .finally(() => {
                if (!cancelled) setSearching(false);
            });

        return () => {
            cancelled = true;
        };
    }, [open, debouncedSearch, linkField]);

    const selectedValues = useMemo(() => {
        const set = new Set<string>();
        for (const row of rows) {
            const val = extractRowValue(row, linkField?.fieldname ?? null);
            if (val) set.add(val);
        }
        return set;
    }, [rows, linkField]);

    const handleAdd = (selectedValue: string) => {
        if (!linkField || !childDocType || selectedValues.has(selectedValue)) {
            setOpen(false);
            return;
        }
        const newRow: Record<string, unknown> = {
            [linkField.fieldname]: selectedValue,
            __islocal: 1,
            parentfield: field.fieldname,
            parenttype: typeof doc?.doctype === 'string' ? doc.doctype : undefined,
            doctype: childDocType,
        };
        onChange([...rows, newRow]);
        setSearch('');
        setOpen(false);
    };

    const handleRemove = (index: number) => {
        if (isDisabled) return;
        const next = rows.filter((_, i) => i !== index);
        onChange(next);
    };

    if (!childDocType) {
        return <div className="text-sm text-destructive">Child DocType not defined</div>;
    }

    return (
        <div
            className={cn(
                'flex min-h-[var(--control-height)] flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1.5',
                error && 'border-destructive',
                isDisabled && 'opacity-70'
            )}
        >
            {rows.map((row, index) => {
                const displayValue = extractRowValue(row, linkField?.fieldname ?? null);
                const key = String(row.name ?? `${displayValue}-${index}`);
                return (
                    <Badge
                        key={key}
                        variant="secondary"
                        className="gap-1 rounded-md px-2 py-0.5 text-xs font-normal"
                    >
                        <span>{displayValue || '-'}</span>
                        {!isDisabled && (
                            <button
                                type="button"
                                aria-label={`Remove ${displayValue || 'item'}`}
                                onClick={() => handleRemove(index)}
                                className="ml-0.5 rounded-sm text-muted-foreground hover:text-foreground"
                            >
                                <X className="h-3 w-3" />
                            </button>
                        )}
                    </Badge>
                );
            })}

            {rows.length === 0 && isDisabled && (
                <span className="text-sm text-muted-foreground">None selected</span>
            )}

            {!isDisabled && (
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            role="combobox"
                            aria-expanded={open}
                            aria-label={`Add ${field.label || field.fieldname}`}
                            disabled={metaLoading || !linkField?.options}
                            className="h-6 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            {metaLoading ? 'Loading...' : 'Add'}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-64 p-0" align="start">
                        <Command shouldFilter={false}>
                            <CommandInput
                                placeholder={`Search ${linkField?.options || 'items'}...`}
                                value={search}
                                onValueChange={setSearch}
                            />
                            <CommandList>
                                {searching && (
                                    <div className="py-4 text-center text-xs text-muted-foreground">
                                        Loading...
                                    </div>
                                )}
                                {!searching && options.length === 0 && (
                                    <CommandEmpty>No results found.</CommandEmpty>
                                )}
                                {!searching &&
                                    options.map((option) => {
                                        const alreadySelected = selectedValues.has(option.value);
                                        return (
                                            <CommandItem
                                                key={option.value}
                                                value={option.value.toLowerCase()}
                                                onSelect={() => handleAdd(option.value)}
                                            >
                                                <Check
                                                    className={cn(
                                                        'mr-2 h-4 w-4',
                                                        alreadySelected ? 'opacity-100' : 'opacity-0'
                                                    )}
                                                />
                                                <div className="flex min-w-0 flex-col">
                                                    <span className="truncate">{option.value}</span>
                                                    {option.description && (
                                                        <span className="truncate text-xs text-muted-foreground">
                                                            {option.description}
                                                        </span>
                                                    )}
                                                </div>
                                            </CommandItem>
                                        );
                                    })}
                            </CommandList>
                        </Command>
                    </PopoverContent>
                </Popover>
            )}
        </div>
    );
};
