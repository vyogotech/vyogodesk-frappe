/**
 * Native React/shadcn host for `frappe.ui.Dialog` and `frappe.prompt` instances opened by
 * Desk client scripts and app bundles (`erpnext.bundle.js`, `meta.__js`, `meta.__list_js`).
 */

import React, { useMemo, useSyncExternalStore } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import type { DocField } from '../core/types';
import { createFormStore, FormStoreProvider } from '../store/formStore';
import { FieldDispatcher } from '../views/fields/FieldDispatcher';
import { deskDialogStore, type DeskDialogSnapshot } from '../lib/deskRuntime';

const SIZE_CLASSES: Record<string, string> = {
  small: 'sm:max-w-md',
  large: 'sm:max-w-3xl',
  'extra-large': 'sm:max-w-5xl',
};

const LAYOUT_FIELDTYPES = new Set(['Section Break', 'Column Break', 'Tab Break']);

const SingleDeskDialog: React.FC<{ dialog: DeskDialogSnapshot }> = ({ dialog }) => {
  // Each dialog gets its own isolated FormStoreProvider so FieldDispatcher hooks resolve cleanly.
  const dialogFormStore = useMemo(
    () =>
      createFormStore({
        name: dialog.id,
        doctype: 'Dialog',
        ...dialog.values,
      }),
    [dialog.id, dialog.values],
  );

  const widthClass = (dialog.size && SIZE_CLASSES[dialog.size]) || 'sm:max-w-lg';

  return (
    <Dialog
      open={dialog.open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          deskDialogStore.dismiss(dialog.id);
        }
      }}
    >
      <DialogContent className={widthClass}>
        <DialogHeader>
          <DialogTitle>{dialog.title}</DialogTitle>
        </DialogHeader>

        <FormStoreProvider value={dialogFormStore}>
          <div className="space-y-4 max-h-[65vh] overflow-y-auto py-2 pr-1">
            {dialog.fields.map((field, index) => {
              const override = dialog.overrides.get(field.fieldname);
              const mergedField = { ...field, ...override } as DocField;
              const fieldKey = field.fieldname || `${field.fieldtype}-${index}`;

              if (mergedField.hidden) return null;

              if (field.fieldtype === 'Section Break') {
                return mergedField.label ? (
                  <div key={fieldKey} className="border-t pt-3 text-sm font-semibold text-foreground">
                    {mergedField.label}
                  </div>
                ) : (
                  <div key={fieldKey} className="border-t my-2" />
                );
              }

              if (LAYOUT_FIELDTYPES.has(field.fieldtype)) {
                return null;
              }

              if (field.fieldtype === 'HTML') {
                return (
                  <div
                    key={fieldKey}
                    className="text-sm text-muted-foreground whitespace-pre-wrap"
                  >
                    {String(mergedField.options ?? '')
                      .replace(/<[^>]*>/g, ' ')
                      .replace(/\s+/g, ' ')
                      .trim()}
                  </div>
                );
              }

              return (
                <FieldDispatcher
                  key={fieldKey}
                  field={mergedField}
                  doctype="Dialog"
                  value={dialog.values[field.fieldname]}
                  doc={dialog.values}
                  onChange={(val) => {
                    dialogFormStore.getState().setValue(field.fieldname, val);
                    deskDialogStore.updateFieldValue(dialog.id, field.fieldname, val);
                  }}
                />
              );
            })}
          </div>
        </FormStoreProvider>

        <DialogFooter>
          {dialog.secondaryActionLabel && (
            <Button
              type="button"
              variant="outline"
              onClick={() => deskDialogStore.invokeSecondary(dialog.id)}
            >
              {dialog.secondaryActionLabel}
            </Button>
          )}
          <Button
            type="button"
            disabled={dialog.primaryDisabled}
            onClick={() => deskDialogStore.invokePrimary(dialog.id)}
          >
            {dialog.primaryActionLabel || 'Submit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const DeskDialogHost: React.FC = () => {
  const dialogs = useSyncExternalStore(
    deskDialogStore.subscribe,
    deskDialogStore.getSnapshot,
    deskDialogStore.getSnapshot,
  );

  if (dialogs.length === 0) return null;

  return (
    <>
      {dialogs.map((dialog) => (
        <SingleDeskDialog key={dialog.id} dialog={dialog} />
      ))}
    </>
  );
};
