// Desk-compatible configuration resolver for List filters, Kanban boards, and Calendar views
// (matching Frappe's `Kanban Board` and `Calendar View` DocTypes).

import type { DocField, DocTypeMeta, FrappeFieldType } from '../../core/types';
import { getFrappeClient } from '../api/client';

// ============================================================================
// Exported Types
// ============================================================================

export type ListViewMode = 'list' | 'kanban' | 'calendar' | 'sheet' | 'gantt';

export interface KanbanColumnConfig {
    name: string;
    indicator?: string;
    archived?: boolean;
}

export interface SavedKanbanBoard {
    name: string;
    reference_doctype: string;
    field_name?: string;
    columns?: KanbanColumnConfig[];
    filters?: string | null;
    private?: 0 | 1;
}

export interface KanbanConfig {
    boardName?: string;
    fieldName: string;
    fieldLabel: string;
    columns: KanbanColumnConfig[];
    isSavedBoard: boolean;
    canMoveCards: boolean;
    candidateFields: Array<{ fieldname: string; label: string; options: string[] }>;
    savedBoards: SavedKanbanBoard[];
}

export interface SavedCalendarView {
    name: string;
    reference_doctype: string;
    subject_field: string;
    start_date_field: string;
    end_date_field?: string;
    all_day?: 0 | 1;
}

export interface CalendarDateFieldOption {
    fieldname: string;
    label: string;
    fieldtype: 'Date' | 'Datetime';
}

export interface DeskCalendarSettings {
    field_map?: {
        start?: string;
        end?: string;
        title?: string;
        id?: string;
        allDay?: string;
        status?: string;
    };
    get_events_method?: string;
    filters?: unknown[];
}

export interface CalendarConfig {
    viewName?: string;
    startField: string;
    endField?: string;
    subjectField: string;
    allDay: boolean;
    isSavedView: boolean;
    getEventsMethod?: string;
    deskFilters?: unknown[];
    candidateDateFields: CalendarDateFieldOption[];
    savedViews: SavedCalendarView[];
}

export interface GanttConfig {
    startField: string;
    endField?: string;
    titleField: string;
    parentField?: string;
    isGroupField?: string;
    progressField?: string;
    statusField?: string;
    isMilestoneField?: string;
    assigneeField?: string;
    candidateDateFields: CalendarDateFieldOption[];
}

// ============================================================================
// Constants
// ============================================================================

const KANBAN_PRIORITY_FIELDS: readonly string[] = [
    'status',
    'workflow_state',
    'priority',
    'stage',
    'state',
];

const DOCSTATUS_KANBAN_CANDIDATE = {
    fieldname: 'docstatus',
    label: 'Document Status',
    options: ['Draft', 'Submitted', 'Cancelled'],
};

const CALENDAR_DATE_PAIRS: ReadonlyArray<readonly [start: string, end: string]> = [
    ['starts_on', 'ends_on'],
    ['exp_start_date', 'exp_end_date'],
    ['from_date', 'to_date'],
    ['start_date', 'end_date'],
    ['posting_date', 'due_date'],
    ['transaction_date', 'delivery_date'],
    ['transaction_date', 'valid_till'],
];

const CALENDAR_PRIORITY_SINGLE_FIELDS: readonly string[] = [
    'posting_date',
    'transaction_date',
    'date',
    'due_date',
    'schedule_date',
];

const GANTT_DATE_PAIRS: ReadonlyArray<readonly [start: string, end: string]> = [
    ['exp_start_date', 'exp_end_date'],
    ['starts_on', 'ends_on'],
    ['from_date', 'to_date'],
    ['start_date', 'end_date'],
    ['planned_start_date', 'planned_end_date'],
    ['expected_start_date', 'expected_end_date'],
    ['posting_date', 'due_date'],
    ['transaction_date', 'delivery_date'],
];

const GANTT_PRIORITY_TITLE_FIELDS: readonly string[] = [
    'subject',
    'title',
    'task_name',
    'project_name',
    'item_name',
];

const GANTT_PRIORITY_PROGRESS_FIELDS: readonly string[] = [
    'progress',
    'percent_complete',
    'per_completed',
    'completion_percent',
];

const PRIMARY_DATE_FILTER_PRIORITY: readonly string[] = [
    'posting_date',
    'transaction_date',
    'date',
    'due_date',
    'schedule_date',
];

const EXCLUDED_FILTER_FIELDTYPES = new Set<FrappeFieldType>([
    'Section Break',
    'Column Break',
    'Tab Break',
    'Heading',
    'Table',
    'Table MultiSelect',
    'HTML',
    'HTML Editor',
    'Button',
    'Password',
    'Image',
    'Attach',
    'Attach Image',
    'Signature',
    'Geolocation',
    'Barcode',
]);

const SECONDARY_FILTER_FIELDTYPES = new Set<FrappeFieldType>([
    'Date',
    'Datetime',
    'Select',
    'Link',
    'Check',
    'Data',
]);

const MAX_FILTERABLE_FIELDS = 24;

const SYNTHETIC_CREATION_DATE_OPTION: CalendarDateFieldOption = {
    fieldname: 'creation',
    label: 'Created On',
    fieldtype: 'Datetime',
};

const SYNTHETIC_MODIFIED_DATE_OPTION: CalendarDateFieldOption = {
    fieldname: 'modified',
    label: 'Last Modified',
    fieldtype: 'Datetime',
};

const SYNTHETIC_CREATION_DOCFIELD: DocField = {
    fieldname: 'creation',
    fieldtype: 'Datetime',
    label: 'Created On',
};

const SYNTHETIC_MODIFIED_DOCFIELD: DocField = {
    fieldname: 'modified',
    fieldtype: 'Datetime',
    label: 'Last Modified',
};

// ============================================================================
// Internal Helpers
// ============================================================================

function parseSelectOptions(raw: string | undefined): string[] {
    if (!raw) return [];
    const seen = new Set<string>();
    const options: string[] = [];
    for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        options.push(trimmed);
    }
    return options;
}

function buildColumnsFromOptions(
    options: string[],
    fieldName: string,
    meta: DocTypeMeta | null
): KanbanColumnConfig[] {
    const stateColors =
        fieldName === 'status' && meta?.states?.length
            ? new Map(
                  meta.states
                      .filter((s) => Boolean(s.title) && Boolean(s.color))
                      .map((s) => [s.title, s.color as string])
              )
            : null;

    return options.map((name) => {
        const indicator = stateColors?.get(name);
        return indicator ? { name, indicator } : { name };
    });
}

interface RawKanbanColumnRow {
    column_name?: unknown;
    indicator?: unknown;
    status?: unknown;
}

function parseKanbanColumns(raw: unknown): KanbanColumnConfig[] {
    if (!Array.isArray(raw)) return [];
    const columns: KanbanColumnConfig[] = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== 'object') continue;
        const row = entry as RawKanbanColumnRow;
        const name = typeof row.column_name === 'string' ? row.column_name.trim() : '';
        if (!name) continue;
        const indicator =
            typeof row.indicator === 'string' && row.indicator.trim().length > 0
                ? row.indicator.trim()
                : undefined;
        columns.push({
            name,
            ...(indicator ? { indicator } : {}),
            archived: row.status === 'Archived',
        });
    }
    return columns;
}

// ============================================================================
// Pure Resolvers
// ============================================================================

/**
 * Finds all `Select` fields with non-empty options, prioritizing common workflow/status fields,
 * and appending `docstatus` for submittable DocTypes (or as the fallback when no Select fields exist).
 */
export function getKanbanCandidateFields(
    meta: DocTypeMeta | null
): Array<{ fieldname: string; label: string; options: string[] }> {
    const fields = meta?.fields ?? [];
    const seen = new Set<string>();
    const indexed: Array<{
        fieldname: string;
        label: string;
        options: string[];
        priority: number;
        order: number;
    }> = [];

    for (let i = 0; i < fields.length; i++) {
        const field = fields[i];
        if (field.fieldtype !== 'Select' || seen.has(field.fieldname)) continue;
        const options = parseSelectOptions(field.options);
        if (options.length === 0) continue;

        seen.add(field.fieldname);
        const prioIdx = KANBAN_PRIORITY_FIELDS.indexOf(field.fieldname);
        indexed.push({
            fieldname: field.fieldname,
            label: field.label?.trim() || field.fieldname,
            options,
            priority: prioIdx === -1 ? Number.MAX_SAFE_INTEGER : prioIdx,
            order: i,
        });
    }

    indexed.sort((a, b) => a.priority - b.priority || a.order - b.order);

    const candidates = indexed.map(({ fieldname, label, options }) => ({
        fieldname,
        label,
        options,
    }));

    if ((Boolean(meta?.is_submittable) || candidates.length === 0) && !seen.has('docstatus')) {
        candidates.push({
            fieldname: DOCSTATUS_KANBAN_CANDIDATE.fieldname,
            label: DOCSTATUS_KANBAN_CANDIDATE.label,
            options: [...DOCSTATUS_KANBAN_CANDIDATE.options],
        });
    }

    return candidates;
}

/**
 * Resolves the active Kanban board configuration from a saved Desk `Kanban Board`,
 * a user-preferred field, or the highest-priority candidate Select/docstatus field.
 */
export function resolveKanbanConfig(
    meta: DocTypeMeta | null,
    options?: {
        savedBoards?: SavedKanbanBoard[];
        activeBoard?: SavedKanbanBoard | null;
        preferredField?: string;
    }
): KanbanConfig {
    const candidateFields = getKanbanCandidateFields(meta);
    const savedBoards = options?.savedBoards ?? [];
    const activeBoard = options?.activeBoard;

    if (activeBoard && activeBoard.field_name) {
        const fieldName = activeBoard.field_name;
        const matchingCandidate = candidateFields.find((c) => c.fieldname === fieldName);
        const metaField = meta?.fields?.find((f) => f.fieldname === fieldName);
        const fieldLabel =
            matchingCandidate?.label ||
            metaField?.label?.trim() ||
            (fieldName === 'docstatus' ? DOCSTATUS_KANBAN_CANDIDATE.label : fieldName);

        const activeColumns = (activeBoard.columns ?? []).filter(
            (col) => !col.archived && col.name.trim().length > 0
        );

        const fallbackOptions =
            matchingCandidate?.options ?? parseSelectOptions(metaField?.options);
        const columns: KanbanColumnConfig[] =
            activeColumns.length > 0
                ? activeColumns
                : buildColumnsFromOptions(fallbackOptions, fieldName, meta);

        return {
            boardName: activeBoard.name,
            fieldName,
            fieldLabel,
            columns,
            isSavedBoard: true,
            canMoveCards: fieldName !== 'docstatus',
            candidateFields,
            savedBoards,
        };
    }

    const preferredCandidate = options?.preferredField
        ? candidateFields.find((c) => c.fieldname === options.preferredField)
        : undefined;
    const selected = preferredCandidate ?? candidateFields[0];

    return {
        fieldName: selected.fieldname,
        fieldLabel: selected.label,
        columns: buildColumnsFromOptions(selected.options, selected.fieldname, meta),
        isSavedBoard: false,
        canMoveCards: selected.fieldname !== 'docstatus',
        candidateFields,
        savedBoards,
    };
}

/**
 * Extracts all `Date` and `Datetime` fields from metadata, ensuring synthetic `creation`
 * and `modified` timestamp options are always appended as deduplicated fallbacks.
 */
export function getCalendarDateFields(meta: DocTypeMeta | null): CalendarDateFieldOption[] {
    const seen = new Set<string>();
    const options: CalendarDateFieldOption[] = [];

    for (const field of meta?.fields ?? []) {
        if (field.fieldtype !== 'Date' && field.fieldtype !== 'Datetime') continue;
        if (seen.has(field.fieldname)) continue;
        seen.add(field.fieldname);
        options.push({
            fieldname: field.fieldname,
            label: field.label?.trim() || field.fieldname,
            fieldtype: field.fieldtype,
        });
    }

    if (!seen.has('creation')) {
        options.push({ ...SYNTHETIC_CREATION_DATE_OPTION });
    }
    if (!seen.has('modified')) {
        options.push({ ...SYNTHETIC_MODIFIED_DATE_OPTION });
    }

    return options;
}

/**
 * Resolves the Calendar View configuration from a saved Desk `Calendar View`,
 * manual field overrides, or Desk-compatible date field pair/single inference.
 */
export function resolveCalendarConfig(
    meta: DocTypeMeta | null,
    options?: {
        savedViews?: SavedCalendarView[];
        activeView?: SavedCalendarView | null;
        preferredStartField?: string;
        preferredEndField?: string;
        deskCalendar?: DeskCalendarSettings | null;
    }
): CalendarConfig {
    const candidateDateFields = getCalendarDateFields(meta);
    const savedViews = options?.savedViews ?? [];
    const activeView = options?.activeView;
    const deskCalendar = options?.deskCalendar;

    if (deskCalendar?.field_map?.start && !options?.preferredStartField) {
        return {
            startField: deskCalendar.field_map.start,
            endField: deskCalendar.field_map.end || undefined,
            subjectField: deskCalendar.field_map.title || meta?.title_field || 'name',
            allDay: Boolean(deskCalendar.field_map.allDay),
            isSavedView: false,
            getEventsMethod: deskCalendar.get_events_method,
            deskFilters: deskCalendar.filters,
            candidateDateFields,
            savedViews,
        };
    }

    if (activeView && activeView.start_date_field) {
        return {
            viewName: activeView.name,
            startField: activeView.start_date_field,
            endField: activeView.end_date_field || undefined,
            subjectField: activeView.subject_field || meta?.title_field || 'name',
            allDay: Boolean(activeView.all_day),
            isSavedView: true,
            candidateDateFields,
            savedViews,
        };
    }

    const dateFieldMap = new Map(candidateDateFields.map((f) => [f.fieldname, f]));

    let inferredStart: string | undefined;
    let inferredEnd: string | undefined;

    for (const [start, end] of CALENDAR_DATE_PAIRS) {
        if (dateFieldMap.has(start) && dateFieldMap.has(end)) {
            inferredStart = start;
            inferredEnd = end;
            break;
        }
    }

    if (!inferredStart) {
        for (const fieldname of CALENDAR_PRIORITY_SINGLE_FIELDS) {
            if (dateFieldMap.has(fieldname)) {
                inferredStart = fieldname;
                break;
            }
        }
    }

    if (!inferredStart) {
        const firstCustomDate = candidateDateFields.find(
            (f) => f.fieldname !== 'creation' && f.fieldname !== 'modified'
        );
        inferredStart = firstCustomDate?.fieldname ?? 'creation';
    }

    const validPreferredStart =
        options?.preferredStartField && dateFieldMap.has(options.preferredStartField)
            ? options.preferredStartField
            : undefined;

    const startField = validPreferredStart ?? inferredStart;

    let endField: string | undefined;
    if (options?.preferredEndField !== undefined) {
        endField =
            options.preferredEndField && dateFieldMap.has(options.preferredEndField)
                ? options.preferredEndField
                : undefined;
    } else if (!validPreferredStart || validPreferredStart === inferredStart) {
        endField = inferredEnd;
    }

    const startFieldMeta = dateFieldMap.get(startField);

    return {
        startField,
        endField,
        subjectField: meta?.title_field || 'name',
        allDay: startFieldMeta?.fieldtype === 'Date',
        isSavedView: false,
        candidateDateFields,
        savedViews,
    };
}

/**
 * Auto-detects Gantt schedule configuration (start/end date pairs, WBS parent & group fields,
 * completion progress field, milestone flag, status, and title field) from `DocTypeMeta`.
 */
export function resolveGanttConfig(
    meta: DocTypeMeta | null,
    options?: {
        preferredStartField?: string;
        preferredEndField?: string;
        preferredProgressField?: string;
    }
): GanttConfig {
    const candidateDateFields = getCalendarDateFields(meta);
    const dateFieldMap = new Map(candidateDateFields.map((f) => [f.fieldname, f]));
    const fields = meta?.fields ?? [];
    const fieldByName = new Map(fields.map((f) => [f.fieldname, f]));

    let inferredStart: string | undefined;
    let inferredEnd: string | undefined;

    for (const [start, end] of GANTT_DATE_PAIRS) {
        if (dateFieldMap.has(start) && dateFieldMap.has(end)) {
            inferredStart = start;
            inferredEnd = end;
            break;
        }
    }

    if (!inferredStart) {
        for (const fieldname of ['exp_start_date', 'start_date', 'starts_on', ...CALENDAR_PRIORITY_SINGLE_FIELDS]) {
            if (dateFieldMap.has(fieldname)) {
                inferredStart = fieldname;
                break;
            }
        }
    }

    if (!inferredStart) {
        const firstCustom = candidateDateFields.find(
            (f) => f.fieldname !== 'creation' && f.fieldname !== 'modified'
        );
        inferredStart = firstCustom?.fieldname ?? 'creation';
    }

    const validPreferredStart =
        options?.preferredStartField && dateFieldMap.has(options.preferredStartField)
            ? options.preferredStartField
            : undefined;

    const startField = validPreferredStart ?? inferredStart;

    let endField: string | undefined;
    if (options?.preferredEndField !== undefined) {
        endField =
            options.preferredEndField && dateFieldMap.has(options.preferredEndField)
                ? options.preferredEndField
                : undefined;
    } else if (!validPreferredStart || validPreferredStart === inferredStart) {
        endField = inferredEnd;
    }

    // Resolve title field
    let titleField = meta?.title_field?.trim() || '';
    if (!titleField || (!fieldByName.has(titleField) && titleField !== 'name')) {
        titleField = '';
        for (const candidate of GANTT_PRIORITY_TITLE_FIELDS) {
            if (fieldByName.has(candidate)) {
                titleField = candidate;
                break;
            }
        }
    }
    if (!titleField) titleField = 'name';

    // Resolve hierarchy parent field (`parent_task`, self-Link `parent_*`, etc.)
    let parentField: string | undefined;
    if (fieldByName.has('parent_task')) {
        parentField = 'parent_task';
    } else {
        const selfParentLink = fields.find(
            (f) =>
                f.fieldtype === 'Link' &&
                ((meta?.name && f.options === meta.name) || f.fieldname.startsWith('parent_'))
        );
        if (selfParentLink && selfParentLink.fieldname.startsWith('parent_')) {
            parentField = selfParentLink.fieldname;
        }
    }

    const isGroupField = fieldByName.has('is_group') ? 'is_group' : undefined;
    const isMilestoneField = fieldByName.has('is_milestone') ? 'is_milestone' : undefined;

    // Resolve progress field
    let progressField: string | undefined =
        options?.preferredProgressField && fieldByName.has(options.preferredProgressField)
            ? options.preferredProgressField
            : undefined;
    if (!progressField) {
        for (const candidate of GANTT_PRIORITY_PROGRESS_FIELDS) {
            if (fieldByName.has(candidate)) {
                progressField = candidate;
                break;
            }
        }
    }
    if (!progressField) {
        const pctField = fields.find(
            (f) => f.fieldtype === 'Percent' && /progress|complete/i.test(f.fieldname)
        );
        if (pctField) progressField = pctField.fieldname;
    }

    const statusField = fieldByName.has('status')
        ? 'status'
        : fieldByName.has('workflow_state')
          ? 'workflow_state'
          : undefined;

    const assigneeField = fieldByName.has('assigned_to')
        ? 'assigned_to'
        : fieldByName.has('completed_by')
          ? 'completed_by'
          : undefined;

    return {
        startField,
        endField,
        titleField,
        ...(parentField ? { parentField } : {}),
        ...(isGroupField ? { isGroupField } : {}),
        ...(progressField ? { progressField } : {}),
        ...(statusField ? { statusField } : {}),
        ...(isMilestoneField ? { isMilestoneField } : {}),
        ...(assigneeField ? { assigneeField } : {}),
        candidateDateFields,
    };
}

/**
 * Returns filterable fields for SmartList: `in_standard_filter` fields first, then
 * `status` and scalar filterable types (`Date`, `Datetime`, `Select`, `Link`, `Check`, `Data`),
 * excluding layout breaks, tables, HTML, buttons, passwords, and hidden fields, capped at 24
 * while always ensuring `creation` and `modified` are present.
 */
export function getFilterableFields(meta: DocTypeMeta | null): DocField[] {
    const fields = meta?.fields ?? [];
    const seen = new Set<string>();
    const ordered: DocField[] = [];

    const isEligible = (field: DocField): boolean =>
        !field.hidden && !EXCLUDED_FILTER_FIELDTYPES.has(field.fieldtype);

    const pushUnique = (field: DocField): void => {
        if (seen.has(field.fieldname)) return;
        seen.add(field.fieldname);
        ordered.push(field);
    };

    // 1. Explicit `in_standard_filter` fields first
    for (const field of fields) {
        if (field.in_standard_filter && isEligible(field)) {
            pushUnique(field);
        }
    }

    // 2. `status` field next if present and eligible
    for (const field of fields) {
        if (field.fieldname === 'status' && isEligible(field)) {
            pushUnique(field);
        }
    }

    // 3. Secondary scalar filterable fields
    for (const field of fields) {
        if (SECONDARY_FILTER_FIELDTYPES.has(field.fieldtype) && isEligible(field)) {
            pushUnique(field);
        }
    }

    const creationField =
        ordered.find((f) => f.fieldname === 'creation') ?? { ...SYNTHETIC_CREATION_DOCFIELD };
    const modifiedField =
        ordered.find((f) => f.fieldname === 'modified') ?? { ...SYNTHETIC_MODIFIED_DOCFIELD };

    const capped = ordered.slice(0, MAX_FILTERABLE_FIELDS);
    const missing: DocField[] = [];
    if (!capped.some((f) => f.fieldname === 'creation')) missing.push(creationField);
    if (!capped.some((f) => f.fieldname === 'modified')) missing.push(modifiedField);

    if (missing.length === 0) return capped;

    const trimmed = [...capped];
    while (trimmed.length + missing.length > MAX_FILTERABLE_FIELDS) {
        let removeIdx = trimmed.length - 1;
        while (
            removeIdx >= 0 &&
            (trimmed[removeIdx].fieldname === 'creation' ||
                trimmed[removeIdx].fieldname === 'modified')
        ) {
            removeIdx--;
        }
        if (removeIdx < 0) break;
        trimmed.splice(removeIdx, 1);
    }

    return [...trimmed, ...missing];
}

/**
 * Returns the best default date field for a quick Date Range filter on SmartList.
 */
export function getPrimaryDateFilterField(meta: DocTypeMeta | null): CalendarDateFieldOption {
    const dateFields = getCalendarDateFields(meta);

    for (const fieldname of PRIMARY_DATE_FILTER_PRIORITY) {
        const match = dateFields.find((f) => f.fieldname === fieldname);
        if (match) return match;
    }

    const firstCustom = dateFields.find(
        (f) => f.fieldname !== 'creation' && f.fieldname !== 'modified'
    );
    if (firstCustom) return firstCustom;

    return dateFields.find((f) => f.fieldname === 'creation') ?? { ...SYNTHETIC_CREATION_DATE_OPTION };
}

// ============================================================================
// Async Frappe Fetchers (gracefully degrade on permission / backend errors)
// ============================================================================

/** Fetches saved Desk `Kanban Board` summaries for a DocType. */
export async function fetchSavedKanbanBoards(doctype: string): Promise<SavedKanbanBoard[]> {
    if (!doctype) return [];
    try {
        const boards = await getFrappeClient().call<SavedKanbanBoard[]>(
            'frappe.desk.doctype.kanban_board.kanban_board.get_kanban_boards',
            { doctype }
        );
        return Array.isArray(boards) ? boards : [];
    } catch {
        return [];
    }
}

/** Fetches full `Kanban Board` details (including column definitions and archived status). */
export async function fetchKanbanBoardDetails(
    boardName: string
): Promise<SavedKanbanBoard | null> {
    if (!boardName) return null;
    try {
        const { doc } = await getFrappeClient().getDoc('Kanban Board', boardName);
        const rawPrivate = doc.private;
        const isPrivate: 0 | 1 | undefined =
            rawPrivate === 1 || rawPrivate === true
                ? 1
                : rawPrivate === 0 || rawPrivate === false
                  ? 0
                  : undefined;

        return {
            name: typeof doc.name === 'string' ? doc.name : boardName,
            reference_doctype:
                typeof doc.reference_doctype === 'string' ? doc.reference_doctype : '',
            field_name: typeof doc.field_name === 'string' ? doc.field_name : undefined,
            columns: parseKanbanColumns(doc.columns),
            filters:
                typeof doc.filters === 'string' || doc.filters === null ? doc.filters : undefined,
            private: isPrivate,
        };
    } catch {
        return null;
    }
}

/** Fetches saved Desk `Calendar View` definitions for a DocType. */
export async function fetchSavedCalendarViews(doctype: string): Promise<SavedCalendarView[]> {
    if (!doctype) return [];
    try {
        const { rows } = await getFrappeClient().getList<SavedCalendarView>({
            doctype: 'Calendar View',
            fields: [
                'name',
                'reference_doctype',
                'subject_field',
                'start_date_field',
                'end_date_field',
                'all_day',
            ],
            filters: [['reference_doctype', '=', doctype]],
            pageLength: 50,
        });
        return Array.isArray(rows) ? rows : [];
    } catch {
        return [];
    }
}
