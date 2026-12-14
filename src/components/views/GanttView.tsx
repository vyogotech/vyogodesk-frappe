import React, { useMemo, useState } from 'react';
import type { DocTypeMeta } from '../../core/types';
import type { ListFilter } from '../../controllers/ListController';
import { GanttChart, type GanttZoom } from '../ui/gantt';
import { createFrappeDocTypeGanttAdapter } from '../../lib/views/frappeGanttAdapter';
import { resolveGanttConfig } from '../../lib/views/viewConfig';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { useToast } from '../../hooks/use-toast';
import { cn } from '../../lib/utils';

export interface GanttViewProps {
  doctype: string;
  /** Preloaded `DocTypeMeta` when mounted inside `SmartList`. */
  meta?: DocTypeMeta | null;
  /** Active server-side list filters shared with `SmartList`. */
  filters?: ListFilter[];
  /** Optional explicit start date field override. */
  startField?: string;
  /** Optional explicit end date field override. */
  endField?: string;
  /** Initial zoom scale (defaults to `'week'`). */
  defaultZoom?: GanttZoom;
  /** Disable schedule mutations when true. */
  readOnly?: boolean;
  /** Hides outer page padding when embedded inside `SmartList`. */
  embedded?: boolean;
  /** Callback to open a task record in `SmartList`'s split-view Sheet. */
  onSelectRecord?: (name: string) => void;
  /** Optional callback fired after schedule edits are saved. */
  onSaved?: () => void;
}

/**
 * `GanttView` — zero-config interactive WBS & SVG Gantt view for any Frappe DocType
 * (`Task`, `Project`, `Work Order`, etc.), mirroring `KanbanView` and `CalendarView`.
 */
export const GanttView: React.FC<GanttViewProps> = ({
  doctype,
  meta = null,
  filters,
  startField: startFieldProp,
  endField: endFieldProp,
  defaultZoom = 'week',
  readOnly = false,
  embedded = false,
  onSelectRecord,
  onSaved,
}) => {
  const { toast } = useToast();
  const [preferredStart, setPreferredStart] = useState<string | undefined>(startFieldProp);
  const [preferredEnd, setPreferredEnd] = useState<string | undefined>(endFieldProp);

  const ganttConfig = useMemo(
    () =>
      resolveGanttConfig(meta, {
        preferredStartField: preferredStart,
        preferredEndField: preferredEnd,
      }),
    [meta, preferredStart, preferredEnd]
  );

  const filtersKey = useMemo(() => JSON.stringify(filters ?? []), [filters]);

  const adapter = useMemo(
    () =>
      createFrappeDocTypeGanttAdapter({
        doctype,
        meta,
        config: ganttConfig,
        filters,
        onTaskOpen: onSelectRecord
          ? (task) => {
              if (!task.id.startsWith('new-')) {
                onSelectRecord(task.id);
              }
            }
          : undefined,
        onSaved: () => {
          toast({
            title: 'Schedule saved',
            description: `${doctype} Gantt schedule updated.`,
          });
          onSaved?.();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doctype, meta, ganttConfig, filtersKey]
  );

  return (
    <div className={cn('flex flex-col gap-3', !embedded && 'p-4 md:p-6')}>
      {ganttConfig.candidateDateFields.length > 1 && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground print:hidden">
          <span>Start field:</span>
          <Select
            value={ganttConfig.startField}
            onValueChange={(val) => setPreferredStart(val)}
          >
            <SelectTrigger aria-label="Gantt start date field" className="h-7 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ganttConfig.candidateDateFields.map((df) => (
                <SelectItem key={df.fieldname} value={df.fieldname} className="text-xs">
                  {df.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <span>End field:</span>
          <Select
            value={ganttConfig.endField ?? '__same__'}
            onValueChange={(val) => setPreferredEnd(val === '__same__' ? '' : val)}
          >
            <SelectTrigger aria-label="Gantt end date field" className="h-7 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__same__" className="text-xs">
                Same as start
              </SelectItem>
              {ganttConfig.candidateDateFields.map((df) => (
                <SelectItem key={df.fieldname} value={df.fieldname} className="text-xs">
                  {df.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <GanttChart
        title={`${doctype} Schedule`}
        adapter={adapter}
        defaultZoom={defaultZoom}
        readOnly={readOnly}
      />
    </div>
  );
};

export default GanttView;
