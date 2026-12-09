import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, MoreHorizontal, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { StatusBadge } from '../StatusBadge';
import type { DocTypeMeta, Document, FrappeFilter, FrappeFilterOperator } from '../../core/types';
import { EventBus } from '../../core/eventbus/EventBus';
import type { ListFilter } from '../../controllers/ListController';
import { getFrappeClient } from '../../lib/api/client';
import { formatDate } from '../../lib/format/formatDate';
import { docstatusTone, type StatusTone } from '../../lib/indicator';
import { cn } from '../../lib/utils';
import { useToast } from '../../hooks/use-toast';
import {
  fetchKanbanBoardDetails,
  fetchSavedKanbanBoards,
  resolveKanbanConfig,
  type KanbanColumnConfig,
  type KanbanConfig,
  type SavedKanbanBoard,
} from '../../lib/views/viewConfig';

export interface KanbanViewProps {
  doctype: string;
  /** Optional explicit grouping field override (legacy/manual prop). */
  fieldToGroup?: string;
  /** Optional explicit column names override (legacy/manual prop). */
  statuses?: string[];
  /** Optional preloaded DocTypeMeta (avoids duplicate fetch when embedded in SmartList). */
  meta?: DocTypeMeta | null;
  /** Optional active list filters passed down from SmartList. */
  filters?: ListFilter[];
  /** When true, disables drag-and-drop and Move-to column mutations. */
  readOnly?: boolean;
  /** Optional handler when clicking a card (e.g. open split-view Sheet); defaults to Link navigation. */
  onSelectRecord?: (name: string) => void;
  /** Embedded mode hides outer page padding when mounted inside SmartList. */
  embedded?: boolean;
}

const DEFAULT_KANBAN_STATUSES: readonly string[] = ['Draft', 'Submitted', 'Cancelled'];

const DOCSTATUS_LABELS: Readonly<Record<number, string>> = {
  0: 'Draft',
  1: 'Submitted',
  2: 'Cancelled',
};

const VALID_OPERATORS = new Set<FrappeFilterOperator>([
  '=',
  '!=',
  '>',
  '<',
  '>=',
  '<=',
  'like',
  'not like',
  'in',
  'not in',
  'is',
  'between',
]);

function isFilterOperator(value: unknown): value is FrappeFilterOperator {
  return typeof value === 'string' && VALID_OPERATORS.has(value as FrappeFilterOperator);
}

/** Parses Frappe's JSON filter string stored on a saved `Kanban Board` into `FrappeFilter[]`. */
function parseBoardFilters(raw: string | null | undefined): FrappeFilter[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: FrappeFilter[] = [];
    for (const entry of parsed) {
      if (!Array.isArray(entry)) continue;
      if (entry.length === 4 && typeof entry[1] === 'string' && isFilterOperator(entry[2])) {
        result.push([entry[1], entry[2], entry[3]]);
      } else if (entry.length === 3 && typeof entry[0] === 'string' && isFilterOperator(entry[1])) {
        result.push([entry[0], entry[1], entry[2]]);
      }
    }
    return result;
  } catch {
    return [];
  }
}

function resolveCardColumn(
  doc: Record<string, unknown>,
  fieldName: string,
  fallbackColumn: string
): string {
  const rawVal = doc[fieldName];
  if (fieldName === 'docstatus') {
    const numeric = typeof rawVal === 'number' ? rawVal : Number(rawVal);
    if (!Number.isNaN(numeric) && numeric in DOCSTATUS_LABELS) {
      return DOCSTATUS_LABELS[numeric];
    }
    return 'Draft';
  }
  if (rawVal === undefined || rawVal === null || String(rawVal).trim() === '') {
    return fallbackColumn;
  }
  return String(rawVal);
}

function getColumnTone(columnName: string, fieldName: string): StatusTone {
  if (fieldName === 'docstatus') {
    if (columnName === 'Submitted') return docstatusTone(1);
    if (columnName === 'Cancelled') return docstatusTone(2);
    return docstatusTone(0);
  }
  return 'neutral';
}

function getCardTitle(doc: Record<string, unknown>, titleField?: string): {
  docName: string;
  title: string;
} {
  const docName = String(doc.name ?? '');
  const rawTitle = titleField ? doc[titleField] : undefined;
  const title =
    rawTitle !== undefined && rawTitle !== null && String(rawTitle).trim().length > 0
      ? String(rawTitle).trim()
      : docName;
  return { docName, title };
}

interface DragData {
  columnName: string;
  doc: Record<string, unknown>;
}

// ============================================================================
// Card & Column Subcomponents
// ============================================================================

interface KanbanCardBodyProps {
  doctype: string;
  doc: Record<string, unknown>;
  titleField?: string;
  onSelectRecord?: (name: string) => void;
  dragHandle?: React.ReactNode;
  moveMenu?: React.ReactNode;
  className?: string;
}

const KanbanCardBody: React.FC<KanbanCardBodyProps> = ({
  doctype,
  doc,
  titleField,
  onSelectRecord,
  dragHandle,
  moveMenu,
  className,
}) => {
  const { docName, title } = getCardTitle(doc, titleField);
  const docModified = doc.modified ? String(doc.modified) : undefined;

  return (
    <Card className={cn('hover:shadow-md transition-shadow', className)}>
      <CardHeader className="p-3 pb-1 flex flex-row items-start justify-between gap-1.5 space-y-0">
        <div className="flex items-start gap-1.5 min-w-0 flex-1">
          {dragHandle}
          <div className="min-w-0 flex-1">
            <CardTitle className="text-xs font-bold text-primary leading-snug">
              {onSelectRecord ? (
                <button
                  type="button"
                  onClick={() => onSelectRecord(docName)}
                  className="text-left hover:underline truncate block w-full"
                >
                  {title}
                </button>
              ) : (
                <Link
                  to={`/doctype/${doctype}/${docName}`}
                  className="hover:underline truncate block"
                >
                  {title}
                </Link>
              )}
            </CardTitle>
            {title !== docName && (
              <p className="text-[11px] text-muted-foreground truncate mt-0.5">{docName}</p>
            )}
          </div>
        </div>
        {moveMenu}
      </CardHeader>
      <CardContent className="p-3 pt-1 text-[11px] text-muted-foreground">
        Modified: {docModified ? formatDate(docModified) : '-'}
      </CardContent>
    </Card>
  );
};

interface DraggableKanbanCardProps {
  doctype: string;
  doc: Record<string, unknown>;
  columnName: string;
  titleField?: string;
  canMove: boolean;
  targetColumns: string[];
  onMoveCard: (docName: string, fromCol: string, toCol: string) => void;
  onSelectRecord?: (name: string) => void;
}

const DraggableKanbanCard: React.FC<DraggableKanbanCardProps> = ({
  doctype,
  doc,
  columnName,
  titleField,
  canMove,
  targetColumns,
  onMoveCard,
  onSelectRecord,
}) => {
  const docName = String(doc.name ?? '');
  const dragData: DragData = { columnName, doc };
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: docName,
    data: dragData,
    disabled: !canMove,
  });

  const style: React.CSSProperties | undefined = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  const dragHandle = canMove ? (
    <button
      type="button"
      aria-label={`Drag ${docName}`}
      className="mt-0.5 text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
      {...listeners}
      {...attributes}
    >
      <GripVertical className="h-3.5 w-3.5" />
    </button>
  ) : null;

  const moveMenu =
    canMove && targetColumns.length > 0 ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            aria-label={`Move ${docName} to…`}
            title="Move to…"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel className="text-xs">Move to…</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {targetColumns.map((targetCol) => (
            <DropdownMenuItem
              key={targetCol}
              onSelect={() => onMoveCard(docName, columnName, targetCol)}
            >
              {targetCol}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null;

  return (
    <div ref={setNodeRef} style={style} className={cn(isDragging && 'opacity-40')}>
      <KanbanCardBody
        doctype={doctype}
        doc={doc}
        titleField={titleField}
        onSelectRecord={onSelectRecord}
        dragHandle={dragHandle}
        moveMenu={moveMenu}
      />
    </div>
  );
};

interface DroppableKanbanColumnProps {
  doctype: string;
  column: KanbanColumnConfig;
  fieldName: string;
  cards: Record<string, unknown>[];
  allColumnNames: string[];
  titleField?: string;
  canMove: boolean;
  onMoveCard: (docName: string, fromCol: string, toCol: string) => void;
  onSelectRecord?: (name: string) => void;
}

const DroppableKanbanColumn: React.FC<DroppableKanbanColumnProps> = ({
  doctype,
  column,
  fieldName,
  cards,
  allColumnNames,
  titleField,
  canMove,
  onMoveCard,
  onSelectRecord,
}) => {
  const { setNodeRef, isOver } = useDroppable({
    id: column.name,
    disabled: !canMove,
  });

  const targetColumns = useMemo(
    () => allColumnNames.filter((name) => name !== column.name),
    [allColumnNames, column.name]
  );

  return (
    <div
      ref={setNodeRef}
      data-kanban-column={column.name}
      className={cn(
        'w-80 shrink-0 bg-muted/30 p-4 rounded-xl border space-y-4 transition-colors',
        isOver && canMove && 'ring-2 ring-primary/50 bg-accent/40'
      )}
    >
      <div className="flex justify-between items-center gap-2">
        <StatusBadge
          indicator={column.indicator}
          tone={getColumnTone(column.name, fieldName)}
          className="font-medium"
        >
          {column.name}
        </StatusBadge>
        <Badge variant="secondary" className="text-xs">
          {cards.length}
        </Badge>
      </div>

      <div className="space-y-3 min-h-[2rem]">
        {cards.map((doc) => (
          <DraggableKanbanCard
            key={String(doc.name ?? '')}
            doctype={doctype}
            doc={doc}
            columnName={column.name}
            titleField={titleField}
            canMove={canMove}
            targetColumns={targetColumns}
            onMoveCard={onMoveCard}
            onSelectRecord={onSelectRecord}
          />
        ))}
        {!cards.length && (
          <div className="p-6 text-center text-xs text-muted-foreground border border-dashed rounded-lg">
            No records
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// Main Component
// ============================================================================

/**
 * Desk-compatible Kanban Board view.
 * Resolves saved Frappe `Kanban Board` definitions or DocTypeMeta Select/docstatus fields,
 * supports drag-and-drop (`@dnd-kit/core`) and accessible "Move to…" column transitions with
 * optimistic updates and server-error rollback.
 */
export const KanbanView: React.FC<KanbanViewProps> = ({
  doctype,
  fieldToGroup,
  statuses,
  meta: propMeta,
  filters,
  readOnly = false,
  onSelectRecord,
  embedded = false,
}) => {
  const { toast } = useToast();

  const [fetchedMeta, setFetchedMeta] = useState<DocTypeMeta | null>(null);
  const [savedBoards, setSavedBoards] = useState<SavedKanbanBoard[]>([]);
  const [activeBoard, setActiveBoard] = useState<SavedKanbanBoard | null>(null);
  const [selectedField, setSelectedField] = useState<string | undefined>(fieldToGroup);
  const [hasUserSwitchedView, setHasUserSwitchedView] = useState(false);
  const [configReady, setConfigReady] = useState(false);
  const [loadingBoardDetails, setLoadingBoardDetails] = useState(false);

  const [columns, setColumns] = useState<Record<string, Record<string, unknown>[]>>({});
  const columnsRef = useRef<Record<string, Record<string, unknown>[]>>({});
  const suppressSelfEventRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [activeDragDoc, setActiveDragDoc] = useState<Record<string, unknown> | null>(null);

  const commitColumns = useCallback((next: Record<string, Record<string, unknown>[]>) => {
    columnsRef.current = next;
    setColumns(next);
  }, []);

  const effectiveMeta = propMeta !== undefined ? propMeta : fetchedMeta;

  // Stabilize array props so inline literals from parents never cause infinite effects.
  const statusesKey = useMemo(() => (statuses ? statuses.join('\0') : ''), [statuses]);
  const explicitStatuses = useMemo<string[] | undefined>(
    () => (statusesKey ? statusesKey.split('\0').filter((s) => s.length > 0) : undefined),
    [statusesKey]
  );

  const filtersKey = useMemo(() => JSON.stringify(filters ?? []), [filters]);
  const propFrappeFilters = useMemo<FrappeFilter[]>(() => {
    const parsed = JSON.parse(filtersKey) as ListFilter[];
    return parsed.map((f) => [f.fieldname, f.operator, f.value]);
  }, [filtersKey]);

  // Bootstrap metadata (when not supplied) and saved Desk Kanban Boards.
  useEffect(() => {
    let cancelled = false;
    setConfigReady(false);
    setActiveBoard(null);
    setSelectedField(fieldToGroup);
    setHasUserSwitchedView(false);

    async function bootstrap() {
      const metaPromise: Promise<DocTypeMeta | null> =
        propMeta !== undefined
          ? Promise.resolve(propMeta)
          : (async () => {
              try {
                const client = getFrappeClient();
                if (typeof client.getMeta !== 'function') return null;
                const { meta } = await client.getMeta(doctype);
                return meta ?? null;
              } catch {
                return null;
              }
            })();

      const boardsPromise = fetchSavedKanbanBoards(doctype).then((rows) =>
        rows.filter(
          (b): b is SavedKanbanBoard =>
            Boolean(b) &&
            typeof b.name === 'string' &&
            b.name.trim().length > 0 &&
            (!b.reference_doctype || b.reference_doctype === doctype)
        )
      );

      const [loadedMeta, boards] = await Promise.all([metaPromise, boardsPromise]);
      if (cancelled) return;

      if (propMeta === undefined) {
        setFetchedMeta(loadedMeta);
      }
      setSavedBoards(boards);

      // Auto-select the first saved Kanban Board unless explicit legacy props were passed.
      const hasExplicitOverride = Boolean(fieldToGroup) || Boolean(explicitStatuses?.length);
      if (!hasExplicitOverride && boards.length > 0) {
        const details = await fetchKanbanBoardDetails(boards[0].name);
        if (cancelled) return;
        setActiveBoard(details ?? boards[0]);
      }

      setConfigReady(true);
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [doctype, fieldToGroup, explicitStatuses, propMeta]);

  // Resolve active KanbanConfig, honoring explicit legacy `fieldToGroup`/`statuses` until switched.
  const config = useMemo<KanbanConfig>(() => {
    const resolved = resolveKanbanConfig(effectiveMeta, {
      savedBoards,
      activeBoard,
      preferredField: selectedField,
    });

    if (activeBoard) {
      return resolved;
    }

    let nextConfig = resolved;
    const requestedField = selectedField;

    if (requestedField && nextConfig.fieldName !== requestedField) {
      const fallbackNames =
        !hasUserSwitchedView && explicitStatuses?.length
          ? explicitStatuses
          : [...DEFAULT_KANBAN_STATUSES];
      const hasCandidate = nextConfig.candidateFields.some(
        (c) => c.fieldname === requestedField
      );
      nextConfig = {
        ...nextConfig,
        fieldName: requestedField,
        fieldLabel: requestedField,
        columns: fallbackNames.map((name) => ({ name })),
        isSavedBoard: false,
        canMoveCards: requestedField !== 'docstatus',
        candidateFields: hasCandidate
          ? nextConfig.candidateFields
          : [
              { fieldname: requestedField, label: requestedField, options: fallbackNames },
              ...nextConfig.candidateFields,
            ],
      };
    } else if (!hasUserSwitchedView && explicitStatuses?.length) {
      const existingByName = new Map(nextConfig.columns.map((c) => [c.name, c]));
      nextConfig = {
        ...nextConfig,
        columns: explicitStatuses.map((name) => existingByName.get(name) ?? { name }),
      };
    }

    return nextConfig;
  }, [effectiveMeta, savedBoards, activeBoard, selectedField, hasUserSwitchedView, explicitStatuses]);

  const titleField = effectiveMeta?.title_field;
  const canMove = !readOnly && config.canMoveCards;

  const boardFilters = useMemo<FrappeFilter[]>(
    () => (config.isSavedBoard ? parseBoardFilters(activeBoard?.filters) : []),
    [config.isSavedBoard, activeBoard?.filters]
  );

  const loadKanbanData = useCallback(async () => {
    if (!configReady || loadingBoardDetails) return;
    setLoading(true);
    try {
      const uniqueFields = Array.from(
        new Set(
          ['name', 'modified', 'docstatus', config.fieldName, titleField].filter(
            (f): f is string => Boolean(f)
          )
        )
      );
      const mergedFilters = [...boardFilters, ...propFrappeFilters];

      const { rows } = await getFrappeClient().getList<Record<string, unknown>>({
        doctype,
        fields: uniqueFields,
        filters: mergedFilters.length > 0 ? mergedFilters : undefined,
        pageLength: 100,
        orderBy: 'modified desc',
      });

      const grouped: Record<string, Record<string, unknown>[]> = {};
      for (const col of config.columns) {
        grouped[col.name] = [];
      }

      const fallbackCol = config.columns[0]?.name ?? 'Draft';
      for (const doc of rows ?? []) {
        const colName = resolveCardColumn(doc, config.fieldName, fallbackCol);
        if (!grouped[colName]) {
          grouped[colName] = [];
        }
        grouped[colName].push(doc);
      }

      commitColumns(grouped);
    } catch (err) {
      console.error('Failed to load kanban data:', err);
      const empty: Record<string, Record<string, unknown>[]> = {};
      for (const col of config.columns) {
        empty[col.name] = [];
      }
      commitColumns(empty);
    } finally {
      setLoading(false);
    }
  }, [
    configReady,
    loadingBoardDetails,
    doctype,
    config.fieldName,
    config.columns,
    titleField,
    boardFilters,
    propFrappeFilters,
    commitColumns,
  ]);

  useEffect(() => {
    void loadKanbanData();
  }, [loadKanbanData]);

  useEffect(() => {
    const handleMutation = (payload: { doctype: string }) => {
      if (payload.doctype !== doctype || suppressSelfEventRef.current) return;
      void loadKanbanData();
    };
    const unsubSaved = EventBus.on('doc:saved', handleMutation);
    const unsubDeleted = EventBus.on('doc:deleted', handleMutation);
    return () => {
      unsubSaved();
      unsubDeleted();
    };
  }, [doctype, loadKanbanData]);

  // Combine configured columns with any extra column keys present in fetched records.
  const displayColumns = useMemo<KanbanColumnConfig[]>(() => {
    const known = new Set(config.columns.map((c) => c.name));
    const extras: KanbanColumnConfig[] = Object.keys(columns)
      .filter((key) => !known.has(key))
      .map((name) => ({ name }));
    return [...config.columns, ...extras];
  }, [config.columns, columns]);

  const allColumnNames = useMemo(
    () => displayColumns.map((col) => col.name),
    [displayColumns]
  );

  const handleMoveCard = useCallback(
    async (docName: string, fromCol: string, toCol: string) => {
      if (!canMove || fromCol === toCol) return;

      const prev = columnsRef.current;
      const sourceList = prev[fromCol] ?? [];
      const cardIndex = sourceList.findIndex((d) => String(d.name ?? '') === docName);
      if (cardIndex === -1) return;

      const card = sourceList[cardIndex];
      const updatedCard: Record<string, unknown> = {
        ...card,
        [config.fieldName]: toCol,
      };
      const nextFrom = [
        ...sourceList.slice(0, cardIndex),
        ...sourceList.slice(cardIndex + 1),
      ];
      const nextTo = [...(prev[toCol] ?? []), updatedCard];
      const nextFromNames = nextFrom.map((d) => String(d.name ?? ''));
      const nextToNames = nextTo.map((d) => String(d.name ?? ''));

      commitColumns({
        ...prev,
        [fromCol]: nextFrom,
        [toCol]: nextTo,
      });

      try {
        if (config.isSavedBoard && config.boardName) {
          await getFrappeClient().call(
            'frappe.desk.doctype.kanban_board.kanban_board.update_order_for_single_card',
            {
              board_name: config.boardName,
              docname: docName,
              from_colname: fromCol,
              to_colname: toCol,
              from_order: JSON.stringify(nextFromNames),
              to_order: JSON.stringify(nextToNames),
            }
          );
        } else {
          await getFrappeClient().call('frappe.client.set_value', {
            doctype,
            name: docName,
            fieldname: config.fieldName,
            value: toCol,
          });
        }
        suppressSelfEventRef.current = true;
        try {
          EventBus.emit('doc:saved', {
            doctype,
            name: docName,
            doc: { ...updatedCard, name: docName, doctype } as Document,
          });
        } finally {
          suppressSelfEventRef.current = false;
        }
      } catch (err) {
        commitColumns(prev);
        toast({
          variant: 'destructive',
          title: 'Failed to move card',
          description:
            err instanceof Error
              ? err.message
              : `Could not move ${docName} to ${toCol}.`,
        });
      }
    },
    [canMove, config.boardName, config.fieldName, config.isSavedBoard, doctype, commitColumns, toast]
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const data = event.active.data.current as DragData | undefined;
    setActiveDragDoc(data?.doc ?? null);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveDragDoc(null);
      if (!canMove) return;
      const { active, over } = event;
      if (!over) return;
      const docName = String(active.id);
      const data = active.data.current as DragData | undefined;
      const fromCol = data?.columnName;
      const toCol = String(over.id);
      if (!fromCol || fromCol === toCol) return;
      void handleMoveCard(docName, fromCol, toCol);
    },
    [canMove, handleMoveCard]
  );

  const selectValue =
    config.isSavedBoard && config.boardName
      ? `board:${config.boardName}`
      : `field:${config.fieldName}`;

  const handleSelectorChange = useCallback(
    async (value: string) => {
      setHasUserSwitchedView(true);
      if (value.startsWith('board:')) {
        const boardName = value.slice('board:'.length);
        const summary = savedBoards.find((b) => b.name === boardName) ?? null;
        setSelectedField(undefined);
        setLoadingBoardDetails(true);
        try {
          const details = await fetchKanbanBoardDetails(boardName);
          setActiveBoard(details ?? summary);
        } finally {
          setLoadingBoardDetails(false);
        }
      } else if (value.startsWith('field:')) {
        const fieldname = value.slice('field:'.length);
        setActiveBoard(null);
        setSelectedField(fieldname);
      }
    },
    [savedBoards]
  );

  const isBusy = loading || loadingBoardDetails || !configReady;

  return (
    <div className={cn(embedded ? 'flex w-full flex-col gap-4' : 'flex w-full flex-col gap-4 p-4 md:p-6')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={selectValue} onValueChange={(v) => void handleSelectorChange(v)}>
            <SelectTrigger
              aria-label="Kanban board or group field"
              className="h-9 w-[240px] text-xs"
            >
              <SelectValue placeholder="Select board or field" />
            </SelectTrigger>
            <SelectContent>
              {config.savedBoards.length > 0 && (
                <SelectGroup>
                  <SelectLabel className="text-xs">Saved Boards</SelectLabel>
                  {config.savedBoards.map((board) => (
                    <SelectItem key={`board:${board.name}`} value={`board:${board.name}`}>
                      {board.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              <SelectGroup>
                <SelectLabel className="text-xs">Group By</SelectLabel>
                {config.candidateFields.map((field) => (
                  <SelectItem key={`field:${field.fieldname}`} value={`field:${field.fieldname}`}>
                    {field.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          {(readOnly || !config.canMoveCards) && (
            <Badge variant="outline" className="text-xs text-muted-foreground">
              Read-only
            </Badge>
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadKanbanData()}
          disabled={isBusy}
          aria-label="Refresh kanban"
        >
          <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', isBusy && 'animate-spin')} />
          Refresh
        </Button>
      </div>

      {isBusy ? (
        <div className="p-8 text-center text-sm text-muted-foreground">Loading Kanban...</div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveDragDoc(null)}
        >
          <div className="flex gap-6 overflow-x-auto pb-4">
            {displayColumns.map((col) => (
              <DroppableKanbanColumn
                key={col.name}
                doctype={doctype}
                column={col}
                fieldName={config.fieldName}
                cards={columns[col.name] ?? []}
                allColumnNames={allColumnNames}
                titleField={titleField}
                canMove={canMove}
                onMoveCard={(docName, fromCol, toCol) => void handleMoveCard(docName, fromCol, toCol)}
                onSelectRecord={onSelectRecord}
              />
            ))}
          </div>

          <DragOverlay>
            {activeDragDoc ? (
              <KanbanCardBody
                doctype={doctype}
                doc={activeDragDoc}
                titleField={titleField}
                className="w-72 shadow-lg ring-2 ring-primary/40"
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
};
