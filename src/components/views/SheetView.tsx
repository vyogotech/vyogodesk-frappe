import React, { useMemo } from 'react';
import type { DocPerm, DocTypeMeta } from '../../core/types';
import type { ListFilter } from '../../controllers/ListController';
import { EditableGrid } from '../ui/editable-grid';
import { createFrappeDocTypeGridAdapter } from '../../lib/views/frappeGridAdapter';
import { useToast } from '../../hooks/use-toast';
import { cn } from '../../lib/utils';

export interface SheetViewProps {
  doctype: string;
  /** Preloaded `DocTypeMeta` when mounted inside `SmartList`. */
  meta?: DocTypeMeta | null;
  /** Preloaded `DocPerm` rows for field-level `permlevel` & mask enforcement. */
  docperms?: readonly DocPerm[];
  /** Active server-side list filters shared with `SmartList`. */
  filters?: ListFilter[];
  /** Optional explicit field names to display in the sheet. */
  columns?: readonly string[];
  /** Disable cell edits and row mutations when true. */
  readOnly?: boolean;
  /** Hides outer page padding when embedded inside `SmartList`. */
  embedded?: boolean;
  /** Callback to open a record in `SmartList`'s split-view Sheet. */
  onSelectRecord?: (name: string) => void;
  /** Optional callback fired after batch save succeeds. */
  onSaved?: () => void;
}

/**
 * `SheetView` — spreadsheet-grade bulk editing view for any Frappe DocType,
 * mirroring `KanbanView` and `CalendarView` inside `SmartList`.
 */
export const SheetView: React.FC<SheetViewProps> = ({
  doctype,
  meta = null,
  docperms,
  filters,
  columns,
  readOnly = false,
  embedded = false,
  onSelectRecord,
  onSaved,
}) => {
  const { toast } = useToast();
  const filtersKey = useMemo(() => JSON.stringify(filters ?? []), [filters]);
  const columnsKey = useMemo(() => (columns ? columns.join(',') : ''), [columns]);

  const adapter = useMemo(
    () =>
      createFrappeDocTypeGridAdapter({
        doctype,
        meta,
        docperms,
        columns,
        filters,
        readOnly,
        onSaved: () => {
          toast({
            title: 'Saved',
            description: `${doctype} sheet changes saved.`,
          });
          onSaved?.();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doctype, meta, docperms, filtersKey, columnsKey, readOnly]
  );

  return (
    <div className={cn(!embedded && 'p-4 md:p-6')}>
      <EditableGrid
        title={`${doctype} Sheet`}
        adapter={adapter}
        readOnly={readOnly}
        onRowOpen={
          onSelectRecord
            ? (row) => {
                if (!row.id.startsWith('new-') && !row.id.startsWith('row-')) {
                  onSelectRecord(row.id);
                }
              }
            : undefined
        }
      />
    </div>
  );
};

export default SheetView;
