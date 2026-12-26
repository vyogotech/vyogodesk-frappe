import React, { useId, useMemo } from 'react';
import { Clock, Image as ImageIcon } from 'lucide-react';
import type { FieldRenderer, FieldRendererProps, FrappeFieldType } from '../../core/types';
import { FieldRegistry } from '../../core/registry/FieldRegistry';
import { parseSelectOptions, parseSelectOptionValues } from '../../lib/frappe/selectOptions';
import { cn } from '../../lib/utils';
import { resolveLucideIcon } from '../../lib/icons';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Checkbox } from '../../components/ui/checkbox';
import { DatePicker, DateTimePicker, parseIsoDate } from '../../components/ui/date-picker';
import { AttachField, AttachImageField } from './AttachField';
import { DurationField } from './DurationField';
import { LinkField } from './LinkField';
import { TableField } from './TableField';
import { TableMultiSelectField } from './TableMultiSelectField';
import {
    LazyCodeEditorField,
    LazyMarkdownEditorField,
    LazyRichTextEditorField,
} from './rich/LazyRichFields';

function pad2(n: number): string {
    return String(n).padStart(2, '0');
}

function normalizeTimeValue(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!match) return trimmed;
    const hh = pad2(Number(match[1]));
    const mm = match[2];
    const ss = match[3] ?? '00';
    return `${hh}:${mm}:${ss}`;
}

interface DateFieldConstraints {
    minDate?: Date;
    maxDate?: Date;
    disabledDates?: string[];
}

function parseDateFieldOptions(options?: string): DateFieldConstraints {
    if (!options) return {};
    const trimmed = options.trim();
    if (!trimmed.startsWith('{')) return {};
    try {
        const parsed: unknown = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        const record = parsed as Record<string, unknown>;
        const minDate =
            typeof record.min_date === 'string' ? parseIsoDate(record.min_date) : undefined;
        const maxDate =
            typeof record.max_date === 'string' ? parseIsoDate(record.max_date) : undefined;
        const disabledDates = Array.isArray(record.disabled_dates)
            ? record.disabled_dates.filter((d): d is string => typeof d === 'string')
            : undefined;
        return { minDate, maxDate, disabledDates };
    } catch {
        return {};
    }
}

function resolveImageSrc(
    value: unknown,
    options?: string,
    doc?: Record<string, unknown>
): string {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (options) {
        const trimmed = options.trim();
        if (/^(https?:\/\/|\/|data:image\/)/i.test(trimmed)) return trimmed;
        if (doc && typeof doc[trimmed] === 'string' && String(doc[trimmed]).trim()) {
            return String(doc[trimmed]).trim();
        }
    }
    return '';
}

function stripHtmlToText(raw: string): string {
    return raw
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function asFieldRenderer<T>(renderer: FieldRenderer<T>): FieldRenderer {
    return renderer as unknown as FieldRenderer;
}

// ============================================================================
// Data Field - Basic text input
// ============================================================================

export const DataField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <Input
            type="text"
            placeholder={`Enter ${field.label?.toLowerCase() || field.fieldname}`}
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled || field.read_only}
            className={error ? 'border-destructive' : ''}
        />
    );
};

// ============================================================================
// Phone Field
// ============================================================================

export const PhoneField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <Input
            type="tel"
            placeholder={`Enter ${field.label?.toLowerCase() || 'phone'}`}
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled || field.read_only}
            className={error ? 'border-destructive' : ''}
        />
    );
};

// ============================================================================
// Autocomplete Field - Datalist-backed input from newline-separated options
// ============================================================================

export const AutocompleteField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    const listId = useId();
    const options = useMemo(
        () => parseSelectOptionValues(field.options),
        [field.options]
    );

    return (
        <>
            <Input
                type="text"
                list={options.length > 0 ? listId : undefined}
                placeholder={`Enter ${field.label?.toLowerCase() || field.fieldname}`}
                value={value || ''}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled || field.read_only}
                className={error ? 'border-destructive' : ''}
            />
            {options.length > 0 && (
                <datalist id={listId}>
                    {options.map((opt) => (
                        <option key={opt} value={opt} />
                    ))}
                </datalist>
            )}
        </>
    );
};

// ============================================================================
// Icon Field - Input with live Lucide icon preview
// ============================================================================

export const IconField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    const iconName = typeof value === 'string' && value.trim() ? value.trim() : undefined;
    const PreviewIcon = resolveLucideIcon(iconName);

    return (
        <div className="flex items-center gap-2">
            <div
                data-testid="icon-field-preview"
                title={iconName || 'Default icon'}
                aria-hidden="true"
                className="flex h-control w-[var(--control-height)] shrink-0 items-center justify-center rounded-md border border-input bg-muted/50 text-foreground"
            >
                <PreviewIcon className="h-4 w-4" />
            </div>
            <Input
                type="text"
                placeholder={`Enter ${field.label?.toLowerCase() || 'icon name'}`}
                value={value || ''}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled || field.read_only}
                className={error ? 'border-destructive' : ''}
            />
        </div>
    );
};

// ============================================================================
// Password Field
// ============================================================================

export const PasswordField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <Input
            type="password"
            placeholder={`Enter ${field.label?.toLowerCase() || 'password'}`}
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled || field.read_only}
            className={error ? 'border-destructive' : ''}
        />
    );
};

// ============================================================================
// Text Fields - Textarea variants
// ============================================================================

export const TextField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <Textarea
            placeholder={`Enter ${field.label?.toLowerCase() || field.fieldname}`}
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled || field.read_only}
            className={`min-h-[80px] ${error ? 'border-destructive' : ''}`}
        />
    );
};

export const SmallTextField: React.FC<FieldRendererProps<string>> = TextField;
export const LongTextField: React.FC<FieldRendererProps<string>> = (props) => (
    <TextField {...props} />
);

// ============================================================================
// Code & JSON Field
// ============================================================================

export const CodeField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    const isJsonField =
        field.fieldtype === 'JSON' ||
        (typeof field.options === 'string' && field.options.trim().toUpperCase() === 'JSON');

    const jsonStatus = useMemo<{ valid: boolean; error?: string } | null>(() => {
        if (!isJsonField || !value || !value.trim()) return null;
        try {
            JSON.parse(value);
            return { valid: true };
        } catch (err) {
            return {
                valid: false,
                error: err instanceof Error ? err.message : 'Invalid JSON',
            };
        }
    }, [isJsonField, value]);

    return (
        <div className="space-y-1">
            <Textarea
                placeholder={`Enter ${field.label?.toLowerCase() || field.fieldname}`}
                value={value || ''}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled || field.read_only}
                spellCheck={false}
                className={cn(
                    'min-h-[120px] font-mono text-xs',
                    (error || (jsonStatus && !jsonStatus.valid)) && 'border-destructive'
                )}
            />
            {jsonStatus && (
                <p
                    role={jsonStatus.valid ? 'status' : 'alert'}
                    className={cn(
                        'text-xs',
                        jsonStatus.valid ? 'text-success' : 'text-destructive'
                    )}
                >
                    {jsonStatus.valid ? 'Valid JSON' : `Invalid JSON: ${jsonStatus.error}`}
                </p>
            )}
        </div>
    );
};

// ============================================================================
// Numeric Fields
// ============================================================================

export const IntField: React.FC<FieldRendererProps<number>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <Input
            type="number"
            step="1"
            placeholder={`Enter ${field.label?.toLowerCase() || 'number'}`}
            value={value ?? ''}
            onChange={(e) => onChange(e.target.value ? parseInt(e.target.value, 10) : 0)}
            disabled={disabled || field.read_only}
            className={error ? 'border-destructive' : ''}
        />
    );
};

export const FloatField: React.FC<FieldRendererProps<number>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <Input
            type="number"
            step="0.01"
            placeholder={`Enter ${field.label?.toLowerCase() || 'number'}`}
            value={value ?? ''}
            onChange={(e) => onChange(e.target.value ? parseFloat(e.target.value) : 0)}
            disabled={disabled || field.read_only}
            className={error ? 'border-destructive' : ''}
        />
    );
};

export const CurrencyField: React.FC<FieldRendererProps<number>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
            <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={value ?? ''}
                onChange={(e) => onChange(e.target.value ? parseFloat(e.target.value) : 0)}
                disabled={disabled || field.read_only}
                className={`pl-7 ${error ? 'border-destructive' : ''}`}
            />
        </div>
    );
};

export const PercentField: React.FC<FieldRendererProps<number>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <div className="relative">
            <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                placeholder="0"
                value={value ?? ''}
                onChange={(e) => onChange(e.target.value ? parseFloat(e.target.value) : 0)}
                disabled={disabled || field.read_only}
                className={`pr-7 ${error ? 'border-destructive' : ''}`}
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
        </div>
    );
};

// ============================================================================
// Select Field
// ============================================================================

const CLEAR_SELECT_SENTINEL = '__frappe_select_empty__';

export const SelectField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    const sortOptions = (field as unknown as { sort_options?: boolean | 0 | 1 }).sort_options;
    const { items, allowEmpty } = useMemo(
        () => parseSelectOptions(field.options, sortOptions),
        [field.options, sortOptions]
    );

    const currentValue = value === null || value === undefined ? '' : String(value);
    const effectiveItems = useMemo(() => {
        if (!currentValue || items.some((opt) => opt.value === currentValue)) {
            return items;
        }
        return [{ value: currentValue, label: currentValue }, ...items];
    }, [items, currentValue]);

    return (
        <Select
            value={currentValue}
            onValueChange={(next) => onChange(next === CLEAR_SELECT_SENTINEL ? '' : next)}
            disabled={disabled || field.read_only}
        >
            <SelectTrigger className={error ? 'border-destructive' : ''}>
                <SelectValue placeholder={`Select ${field.label?.toLowerCase() || 'option'}`} />
            </SelectTrigger>
            <SelectContent>
                {allowEmpty && currentValue && !field.reqd && (
                    <SelectItem value={CLEAR_SELECT_SENTINEL} className="text-muted-foreground italic">
                        None
                    </SelectItem>
                )}
                {effectiveItems.map((option) => (
                    <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
};

// ============================================================================
// Checkbox Field
// ============================================================================

export const CheckField: React.FC<FieldRendererProps<boolean>> = ({
    field,
    value,
    onChange,
    disabled,
}) => {
    return (
        <div className="flex items-center space-x-2">
            <Checkbox
                id={field.fieldname}
                checked={value || false}
                onCheckedChange={(checked) => onChange(checked === true)}
                disabled={disabled || field.read_only}
            />
            <label
                htmlFor={field.fieldname}
                className="text-sm text-muted-foreground cursor-pointer"
            >
                {field.label || field.fieldname}
            </label>
        </div>
    );
};

// ============================================================================
// Date/Time Fields
// ============================================================================

export const DateField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    const constraints = useMemo(() => parseDateFieldOptions(field.options), [field.options]);

    return (
        <DatePicker
            id={field.fieldname}
            value={value || ''}
            onChange={onChange}
            placeholder={`Select ${field.label?.toLowerCase() || 'date'}`}
            disabled={Boolean(disabled || field.read_only)}
            error={Boolean(error)}
            minDate={constraints.minDate}
            maxDate={constraints.maxDate}
            disabledDates={constraints.disabledDates}
            aria-label={field.label || field.fieldname}
        />
    );
};

export const DatetimeField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    return (
        <DateTimePicker
            id={field.fieldname}
            value={value || ''}
            onChange={onChange}
            placeholder={`Select ${field.label?.toLowerCase() || 'date & time'}`}
            disabled={Boolean(disabled || field.read_only)}
            error={Boolean(error)}
            aria-label={field.label || field.fieldname}
        />
    );
};

export const TimeField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    const isDisabled = Boolean(disabled || field.read_only);
    const displayValue = value ? normalizeTimeValue(value) : '';

    const handleNow = () => {
        if (isDisabled) return;
        const now = new Date();
        onChange(`${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`);
    };

    return (
        <div className="flex items-center gap-1.5">
            <Input
                type="time"
                step={1}
                aria-label={field.label || field.fieldname}
                value={displayValue}
                onChange={(e) => onChange(normalizeTimeValue(e.target.value))}
                disabled={isDisabled}
                className={cn('h-control flex-1', error && 'border-destructive')}
            />
            {!isDisabled && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleNow}
                    className="h-control shrink-0 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                    title="Set current time"
                >
                    <Clock className="h-3.5 w-3.5" />
                    Now
                </Button>
            )}
        </div>
    );
};

// ============================================================================
// Static / Display / Action Fields
// ============================================================================

export const ButtonField: React.FC<FieldRendererProps<unknown>> = ({
    field,
    disabled,
    frm,
}) => {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => frm?.trigger(field.fieldname)}
            disabled={Boolean(disabled || field.read_only)}
        >
            {field.label || field.fieldname}
        </Button>
    );
};

export const HeadingField: React.FC<FieldRendererProps<unknown>> = ({
    field,
    value,
}) => {
    return (
        <h4 className="pt-1 text-base font-semibold tracking-tight text-foreground">
            {field.label || String(value ?? '')}
        </h4>
    );
};

export const ImageField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    doc,
}) => {
    const src = resolveImageSrc(value, field.options, doc);

    if (!src) {
        return (
            <div className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border bg-muted/30 text-xs text-muted-foreground">
                <ImageIcon className="h-5 w-5" />
                <span>No image</span>
            </div>
        );
    }

    return (
        <div className="inline-flex overflow-hidden rounded-md border border-border bg-muted/20 p-1">
            <img
                src={src}
                alt={field.label || field.fieldname}
                className="max-h-48 max-w-full rounded-sm object-contain"
            />
        </div>
    );
};

export const HtmlField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
}) => {
    const rawContent =
        typeof value === 'string' && value.trim()
            ? value
            : typeof field.options === 'string'
                ? field.options
                : '';
    const safePreview = stripHtmlToText(rawContent);

    return (
        <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm text-foreground whitespace-pre-wrap">
            {safePreview || <span className="text-muted-foreground">-</span>}
        </div>
    );
};

// ============================================================================
// Color Field
// ============================================================================

export const ColorField: React.FC<FieldRendererProps<string>> = ({
    field,
    value,
    onChange,
    disabled,
}) => {
    return (
        <div className="flex items-center gap-2">
            <Input
                type="color"
                value={value || '#000000'}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled || field.read_only}
                className="w-12 h-10 p-1 cursor-pointer"
            />
            <Input
                type="text"
                value={value || ''}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled || field.read_only}
                className="flex-1"
                placeholder="#000000"
            />
        </div>
    );
};

// ============================================================================
// Rating Field
// ============================================================================

export const RatingField: React.FC<FieldRendererProps<number>> = ({
    field,
    value,
    onChange,
    disabled,
}) => {
    const rating = Math.round(value || 0);
    const maxRating = 5;

    return (
        <div className="flex items-center gap-1">
            {Array.from({ length: maxRating }, (_, i) => (
                <button
                    key={i}
                    type="button"
                    className={`text-2xl ${i < rating ? 'text-warning' : 'text-muted-foreground/40'}`}
                    onClick={() => !disabled && onChange(i + 1)}
                    disabled={disabled || field.read_only}
                >
                    ★
                </button>
            ))}
            <span className="ml-2 text-sm text-muted-foreground">({rating}/{maxRating})</span>
        </div>
    );
};

export const ReadOnlyField: React.FC<FieldRendererProps<unknown>> = ({
    value,
}) => {
    return (
        <div className="py-2 px-3 bg-muted rounded-md text-sm">
            {value !== undefined && value !== null ? String(value) : '-'}
        </div>
    );
};

// ============================================================================
// Register all default field renderers
// ============================================================================

export function registerDefaultFieldRenderers(): void {
    const renderers: Record<FrappeFieldType, FieldRenderer> = {
        'Data': asFieldRenderer(DataField),
        'Password': asFieldRenderer(PasswordField),
        'Phone': asFieldRenderer(PhoneField),
        'Autocomplete': asFieldRenderer(AutocompleteField),
        'Icon': asFieldRenderer(IconField),
        'Text': asFieldRenderer(TextField),
        'Small Text': asFieldRenderer(SmallTextField),
        'Long Text': asFieldRenderer(LongTextField),
        'Text Editor': asFieldRenderer(LazyRichTextEditorField),
        'Code': asFieldRenderer(LazyCodeEditorField),
        'HTML Editor': asFieldRenderer(LazyRichTextEditorField),
        'Markdown Editor': asFieldRenderer(LazyMarkdownEditorField),
        'Int': asFieldRenderer(IntField),
        'Long Int': asFieldRenderer(IntField),
        'Float': asFieldRenderer(FloatField),
        'Currency': asFieldRenderer(CurrencyField),
        'Percent': asFieldRenderer(PercentField),
        'Select': asFieldRenderer(SelectField),
        'Check': asFieldRenderer(CheckField),
        'Date': asFieldRenderer(DateField),
        'Datetime': asFieldRenderer(DatetimeField),
        'Time': asFieldRenderer(TimeField),
        'Duration': asFieldRenderer(DurationField),
        'Link': asFieldRenderer(LinkField),
        'Dynamic Link': asFieldRenderer(LinkField),
        'Color': asFieldRenderer(ColorField),
        'Rating': asFieldRenderer(RatingField),
        'Read Only': asFieldRenderer(ReadOnlyField),
        'Attach': asFieldRenderer(AttachField),
        'Attach Image': asFieldRenderer(AttachImageField),
        'Table': asFieldRenderer(TableField),
        'Table MultiSelect': asFieldRenderer(TableMultiSelectField),
        'Signature': asFieldRenderer(DataField),
        'Geolocation': asFieldRenderer(DataField),
        'Barcode': asFieldRenderer(DataField),
        'JSON': asFieldRenderer(LazyCodeEditorField),
        'Section Break': asFieldRenderer(DataField),
        'Column Break': asFieldRenderer(DataField),
        'Tab Break': asFieldRenderer(DataField),
        'HTML': asFieldRenderer(HtmlField),
        'Image': asFieldRenderer(ImageField),
        'Button': asFieldRenderer(ButtonField),
        'Heading': asFieldRenderer(HeadingField),
    };

    for (const [fieldType, renderer] of Object.entries(renderers)) {
        FieldRegistry.register(fieldType as FrappeFieldType, renderer);
    }

    console.log('[FieldRenderers] Registered default renderers for', Object.keys(renderers).length, 'field types');
}
