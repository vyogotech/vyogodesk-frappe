import React, { useCallback } from 'react';
import type { DocField, Document } from '../../core/types';
import type { FormControllerImpl } from '../../controllers/FormController';
import { useFormStore } from '../../store/formStore';
import { FieldDispatcher } from '../fields/FieldDispatcher';

export interface StoreConnectedFieldProps {
  field: DocField;
  doctype: string;
  setValue: (fieldname: string, value: unknown) => void;
  frm: FormControllerImpl | null;
  disabled?: boolean;
}

const DOC_DEPENDENT_FIELDTYPES = new Set<DocField['fieldtype']>([
  'Dynamic Link',
  'Table',
  'Table MultiSelect',
  'Image',
  'Button',
  'HTML',
]);

function fieldNeedsFullDoc(field: DocField, override?: Partial<DocField>): boolean {
  const effective = override ? { ...field, ...override } : field;
  if (DOC_DEPENDENT_FIELDTYPES.has(effective.fieldtype)) return true;
  if (effective.depends_on || effective.mandatory_depends_on || effective.read_only_depends_on) {
    return true;
  }
  if (effective.fieldtype === 'Link' && effective.link_filters) return true;
  return false;
}

const EMPTY_DOC: Record<string, unknown> = {};

/**
 * Memoized field wrapper that subscribes narrowly to its own draft value and error.
 * Only subscribes to the full form draft when the field actually reads cross-field context
 * (`depends_on`, `Dynamic Link`, `Table`, `link_filters`, etc.).
 */
export const StoreConnectedField: React.FC<StoreConnectedFieldProps> = React.memo(
  ({ field, doctype, setValue, frm, disabled }) => {
    const fieldOverride = useFormStore((s) => s.overrides.get(field.fieldname));
    const value = useFormStore((s) => s.draft[field.fieldname]);
    const error = useFormStore((s) => s.errors[field.fieldname]);
    const needsDoc = fieldNeedsFullDoc(field, fieldOverride);
    // Keep hook call count unconditional; unrelated edits return the same EMPTY_DOC reference.
    const doc = useFormStore((s): Document | Record<string, unknown> =>
      needsDoc ? s.draft : EMPTY_DOC
    );

    const handleChange = useCallback(
      (nextValue: unknown) => {
        setValue(field.fieldname, nextValue);
      },
      [setValue, field.fieldname]
    );

    return (
      <FieldDispatcher
        field={field}
        value={value}
        onChange={handleChange}
        doctype={doctype}
        error={error}
        frm={frm}
        doc={doc}
        disabled={disabled}
      />
    );
  }
);

StoreConnectedField.displayName = 'StoreConnectedField';
