import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Loader2, Maximize2 } from 'lucide-react';
import type { DocField, DocTypeMeta, Document } from '../../core/types';
import { useFormController } from '../../hooks/useFormController';
import {
  buildInitialNamePrefill,
  createPromptNameField,
  requiresPromptName,
} from '../../lib/frappe/naming';
import { FormStoreProvider } from '../../store/formStore';
import { FieldDispatcher } from '../fields/FieldDispatcher';
import { useToast } from '../../hooks/use-toast';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../components/ui/sheet';
import { Skeleton } from '../../components/ui/skeleton';

const LazySmartForm = React.lazy(() => import('./SmartForm'));

const NON_INPUT_FIELDTYPES = new Set<DocField['fieldtype']>([
  'Section Break',
  'Column Break',
  'Tab Break',
  'HTML',
  'Button',
  'Heading',
]);

export interface QuickEntryDialogProps {
  doctype: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional text typed in the Link search box, used to pre-fill the new doc's primary field. */
  initialName?: string;
  /** Invoked with the saved server Document so the calling LinkField can immediately select it. */
  onCreated: (doc: Document) => void;
}

export { buildInitialNamePrefill };

/**
 * Mirrors Frappe Desk's `QuickEntryForm.set_meta_and_mandatory_fields` + `validate_for_prompt_autoname`
 * (`frappe/public/js/frappe/form/quick_entry.js`).
 */
export function resolveQuickEntryFields(meta: DocTypeMeta): DocField[] {
  const fields = meta.fields.filter(
    (df) =>
      Boolean(df.reqd || df.allow_in_quick_entry) &&
      !df.read_only &&
      !df.is_virtual &&
      !NON_INPUT_FIELDTYPES.has(df.fieldtype)
  );

  if (requiresPromptName(meta)) {
    return [createPromptNameField(meta), ...fields];
  }

  return fields;
}

/**
 * Matches Desk's `QuickEntryForm.is_quick_entry`:
 * true only when `meta.quick_entry` is enabled, there is at least one quick-entry field,
 * and none of those fields is a child `Table`.
 */
export function supportsQuickEntry(meta: DocTypeMeta, quickFields: readonly DocField[]): boolean {
  if (!meta.quick_entry) return false;
  if (quickFields.length === 0) return false;
  if (quickFields.some((f) => f.fieldtype === 'Table')) return false;
  return true;
}

interface QuickEntryBodyProps {
  doctype: string;
  initialName?: string;
  onCreated: (doc: Document) => void;
  onClose: () => void;
  onSwitchToFullForm: (draftPrefill: Record<string, unknown>) => void;
}

const QuickEntryBody: React.FC<QuickEntryBodyProps> = ({
  doctype,
  initialName,
  onCreated,
  onClose,
  onSwitchToFullForm,
}) => {
  const { toast } = useToast();
  const [promptError, setPromptError] = useState<string | null>(null);
  const prefillAppliedRef = React.useRef(false);

  const { frm, store, doc, meta, isLoading, isSaving, errors, save, setValue } = useFormController({
    doctype,
    name: 'new',
    onSave: (savedDoc) => {
      toast({
        title: 'Created',
        description: `${doctype} "${savedDoc.name}" created.`,
      });
      onCreated(savedDoc);
      onClose();
    },
    onError: (err) => {
      toast({
        title: 'Error',
        description: err.message || `Failed to create ${doctype}`,
        variant: 'destructive',
      });
    },
  });

  const quickFields = useMemo(() => (meta ? resolveQuickEntryFields(meta) : []), [meta]);
  const canUseQuickEntry = useMemo(
    () => (meta ? supportsQuickEntry(meta, quickFields) : true),
    [meta, quickFields]
  );

  // Apply typed Link search text to the appropriate target field once meta loads.
  useEffect(() => {
    if (!meta || !store || prefillAppliedRef.current) return;
    prefillAppliedRef.current = true;
    const prefill = buildInitialNamePrefill(meta, initialName);
    for (const [k, v] of Object.entries(prefill)) {
      if (!store.getState().draft[k]) {
        store.getState().setValue(k, v);
      }
    }
  }, [meta, store, initialName]);

  // If the target DocType does not support Quick Entry (e.g. Company with quick_entry=0),
  // switch seamlessly into the full inline Sheet form while keeping any prefill intact.
  useEffect(() => {
    if (!isLoading && meta && !canUseQuickEntry) {
      onSwitchToFullForm(buildInitialNamePrefill(meta, initialName));
    }
  }, [isLoading, meta, canUseQuickEntry, initialName, onSwitchToFullForm]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (requiresPromptName(meta)) {
      const enteredName = String(doc?.__newname ?? '').trim();
      if (!enteredName) {
        setPromptError(`${meta?.name ?? doctype} Name is required`);
        return;
      }
    }
    setPromptError(null);

    try {
      await save('Save');
    } catch {
      // useFormController onError already toasted the message.
    }
  };

  const handleEditFullForm = () => {
    const draftValues: Record<string, unknown> = {};
    if (doc && meta) {
      for (const field of quickFields) {
        const val = doc[field.fieldname];
        if (val !== undefined && val !== null && val !== '') {
          draftValues[field.fieldname] = val;
        }
      }
    }
    onSwitchToFullForm(draftValues);
  };

  if (isLoading || (meta && !canUseQuickEntry)) {
    return (
      <div className="flex flex-col gap-3 py-4">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-2/3" />
      </div>
    );
  }

  if (!meta || !doc || !store) {
    return (
      <div className="py-4 text-sm text-destructive">
        Unable to load metadata for {doctype}.
      </div>
    );
  }

  return (
    <FormStoreProvider value={store}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
          {quickFields.map((field) => (
            <FieldDispatcher
              key={field.fieldname}
              doctype={doctype}
              field={field}
              value={doc[field.fieldname]}
              onChange={(val) => {
                if (field.fieldname === '__newname') setPromptError(null);
                void setValue(field.fieldname, val);
              }}
              error={field.fieldname === '__newname' ? promptError ?? undefined : errors[field.fieldname]}
              frm={frm ?? undefined}
              doc={doc}
            />
          ))}
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleEditFullForm}
            disabled={isSaving}
            className="gap-1.5"
          >
            <Maximize2 className="size-3.5" />
            Edit Full Form
          </Button>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                `Create ${doctype}`
              )}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </FormStoreProvider>
  );
};

/**
 * Desk-compatible Quick Entry modal + Full Form Sheet triggered from LinkField's
 * "Create a new <DocType>" dropdown action. Keeps the parent form's unsaved state intact
 * and immediately returns the newly created document to the calling Link field.
 */
export const QuickEntryDialog: React.FC<QuickEntryDialogProps> = ({
  doctype,
  open,
  onOpenChange,
  initialName,
  onCreated,
}) => {
  const [mode, setMode] = useState<'quick' | 'full'>('quick');
  const [fullFormPrefill, setFullFormPrefill] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!open) {
      setMode('quick');
      setFullFormPrefill({});
    }
  }, [open, doctype]);

  if (!open) return null;

  if (mode === 'full') {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto p-0 sm:max-w-[800px] [&>button]:hidden"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>New {doctype}</SheetTitle>
            <SheetDescription>
              Create a new {doctype} and select it in the current form.
            </SheetDescription>
          </SheetHeader>
          <Suspense
            fallback={
              <div className="flex flex-col gap-3 p-6">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            }
          >
            <LazySmartForm
              doctype={doctype}
              name="new"
              prefill={fullFormPrefill}
              onSave={(savedDoc) => {
                onCreated(savedDoc);
                onOpenChange(false);
              }}
              onClose={() => onOpenChange(false)}
            />
          </Suspense>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New {doctype}</DialogTitle>
          <DialogDescription>
            Quickly create a new {doctype} record without leaving your current form.
          </DialogDescription>
        </DialogHeader>
        <QuickEntryBody
          doctype={doctype}
          initialName={initialName}
          onCreated={onCreated}
          onClose={() => onOpenChange(false)}
          onSwitchToFullForm={(draftPrefill) => {
            setFullFormPrefill(draftPrefill);
            setMode('full');
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

export default QuickEntryDialog;
