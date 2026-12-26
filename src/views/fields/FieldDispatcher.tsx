import React from 'react';
import type { DocField, Document, FieldRendererProps, FormController } from '../../core/types';
import { FieldRegistry } from '../../core/registry/FieldRegistry';
import { useFormStore } from '../../store/formStore';
import { evaluateFieldVisibility } from '../../lib/expr/dependsOn';
import { getPermissionSession, resolveFieldPermission } from '../../lib/perm/evaluate';
import { isFieldAllowedByList } from '../forms/wizardModel';

// Fallback component if no renderer is found
const FallbackField: React.FC<FieldRendererProps<unknown>> = ({ field, value, onChange, disabled }) => (
    <input
        className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        type="text"
        placeholder={field.label || field.fieldname}
        value={typeof value === 'string' ? value : value == null ? '' : String(value)}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
    />
);

interface FieldDispatcherProps {
    field: DocField;
    value: unknown;
    onChange: (value: unknown) => void;
    doctype: string;
    disabled?: boolean;
    error?: string;
    frm?: FormController | null;
    doc?: Document | Record<string, unknown> | null;
    hideLabel?: boolean;
}

/**
 * FieldDispatcher - Resolves and renders the appropriate field component
 * Checks for overrides before falling back to defaults
 */
export const FieldDispatcher: React.FC<FieldDispatcherProps> = ({
    field,
    value,
    onChange,
    doctype,
    disabled,
    error,
    frm,
    doc,
    hideLabel,
}) => {
    const fieldOverride = useFormStore((s) => s.overrides.get(field.fieldname));
    const docperms = useFormStore((s) => s.docperms);
    const visibleFields = useFormStore((s) => s.visibleFields);

    // Apply field overrides from store
    const effectiveField = fieldOverride ? { ...field, ...fieldOverride } : field;

    // Client-configured field allowlist applies to parent DocType fields only (never child rows)
    // and always preserves fields that are effectively mandatory (`reqd` / `mandatory_depends_on`).
    if (visibleFields && (!frm || frm.doctype === doctype)) {
        const allowedSet = new Set(visibleFields);
        if (
            !isFieldAllowedByList(
                effectiveField,
                { name: '', doctype, ...(doc ?? {}) },
                allowedSet
            )
        ) {
            return null;
        }
    }

    // Field-level permlevel & v16 mask gating (hide unreadable permlevel >= 1 fields; lock
    // read-only permlevel >= 1 or masked fields so saving cannot overwrite protected values).
    const fieldPerm = resolveFieldPermission(effectiveField, {
        docperms,
        ...getPermissionSession(),
    });
    if (!fieldPerm.visible) {
        return null;
    }

    // depends_on/mandatory_depends_on/read_only_depends_on (A6), evaluated against `doc` — the
    // owning document OR, inside a child table, the row itself (A2's scoping fix). Falls back to
    // {} rather than skipping evaluation entirely, since a plain-fieldname depends_on with no doc
    // should read as "falsy" (hidden), not "always visible".
    const visibility = evaluateFieldVisibility(effectiveField, doc ?? {});

    // Skip hidden fields
    if (visibility.hidden) {
        return null;
    }

    const effectiveReadOnly = visibility.readOnly || !fieldPerm.editable || fieldPerm.masked;

    // Resolve renderer from the single source of truth: (doctype, fieldname) override -> fieldtype -> fallback.
    const FieldComponent =
        FieldRegistry.get(field.fieldtype, doctype, field.fieldname) ?? FallbackField;

    const props: FieldRendererProps = {
        field: { ...effectiveField, reqd: visibility.reqd, read_only: effectiveReadOnly },
        value,
        onChange,
        disabled: disabled || effectiveReadOnly,
        error,
        frm: frm ?? undefined,
        doc: doc ?? undefined,
    };

    return (
        <div className="space-y-1">
            {!hideLabel && (
                <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                    {effectiveField.label || effectiveField.fieldname}
                    {!!visibility.reqd && <span className="text-destructive ml-1">*</span>}
                </label>
            )}
            <FieldComponent {...props} />
            {effectiveField.description && !hideLabel && (
                <p className="text-xs text-muted-foreground">{effectiveField.description}</p>
            )}
            {error && (
                <p className="text-xs text-destructive">{error}</p>
            )}
        </div>
    );
};

export default FieldDispatcher;
