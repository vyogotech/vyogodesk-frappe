import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Calendar as CalendarIcon, Filter, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Calendar } from '../ui/calendar';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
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
import type { DocTypeMeta, FrappeFilter } from '../../core/types';
import { EventBus } from '../../core/eventbus/EventBus';
import type { ListFilter } from '../../controllers/ListController';
import { getFrappeClient } from '../../lib/api/client';
import { formatDate } from '../../lib/format/formatDate';
import { cn } from '../../lib/utils';
import {
  fetchSavedCalendarViews,
  resolveCalendarConfig,
  type CalendarConfig,
  type CalendarDateFieldOption,
  type DeskCalendarSettings,
  type SavedCalendarView,
} from '../../lib/views/viewConfig';
import {
  ensureDeskRuntimeInstalled,
  evaluateDeskScript,
  getOrCreateFrappeRuntime,
  isDeskRuntimeEnabled,
  registerDocTypeMeta,
} from '../../lib/deskRuntime';

export interface CalendarViewProps {
  doctype: string;
  /** Optional explicit date field override (legacy/manual prop). */
  fieldToDate?: string;
  /** Optional preloaded DocTypeMeta (avoids duplicate fetch when embedded in SmartList). */
  meta?: DocTypeMeta | null;
  /** Optional active list filters passed down from SmartList. */
  filters?: ListFilter[];
  /** Optional handler when clicking an event card (e.g. open split-view Sheet); defaults to Link navigation. */
  onSelectRecord?: (name: string) => void;
  /** Embedded mode hides outer page padding/title when mounted inside SmartList. */
  embedded?: boolean;
}

const MS_PER_DAY = 86_400_000;
const MAX_UNCLAMPED_SPAN_DAYS = 62;

/** Formats a local Date as Frappe's `YYYY-MM-DD` string without UTC shift. */
function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parses a Frappe date/datetime string into a local midnight Date (avoids UTC off-by-one). */
function parseLocalDateOnly(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const str = String(value).trim();
  if (!str) return null;
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/** Returns `[monthStart, monthEnd]` in `YYYY-MM-DD` for the given month Date. */
function getMonthBounds(month: Date): { monthStart: string; monthEnd: string; firstDay: Date; lastDay: Date } {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  return {
    monthStart: toIsoDate(firstDay),
    monthEnd: toIsoDate(lastDay),
    firstDay,
    lastDay,
  };
}

interface NormalizedCalendarEvent {
  docName: string;
  subject: string;
  rawStart: unknown;
  rawEnd: unknown;
  startDate: Date | null;
  endDate: Date | null;
  status?: string;
}

function normalizeEvent(
  evt: Record<string, unknown>,
  config: CalendarConfig
): NormalizedCalendarEvent {
  const docName = String(evt.name ?? '');
  const rawStart = evt[config.startField] ?? evt.start;
  const rawEnd = (config.endField ? evt[config.endField] : undefined) ?? evt.end;
  const rawSubject = evt[config.subjectField] ?? evt.title;
  const subjectStr =
    rawSubject !== undefined && rawSubject !== null && String(rawSubject).trim().length > 0
      ? String(rawSubject).trim()
      : docName;
  const status =
    typeof evt.status === 'string' && evt.status.trim().length > 0
      ? evt.status.trim()
      : undefined;

  const startDate = parseLocalDateOnly(rawStart);
  const parsedEnd = parseLocalDateOnly(rawEnd);
  const endDate =
    startDate && parsedEnd && parsedEnd.getTime() >= startDate.getTime() ? parsedEnd : startDate;

  return {
    docName,
    subject: subjectStr,
    rawStart,
    rawEnd,
    startDate,
    endDate,
    status,
  };
}

/**
 * Desk-compatible Calendar View.
 * Resolves saved `Calendar View` DocType configs or DocTypeMeta date fields, loads events via
 * `frappe.desk.calendar.get_events` with automatic `getList` fallback, highlights days with
 * events, and supports multi-day spans and embedded SmartList usage.
 */
export const CalendarView: React.FC<CalendarViewProps> = ({
  doctype,
  fieldToDate,
  meta: propMeta,
  filters,
  onSelectRecord,
  embedded = false,
}) => {
  const [fetchedMeta, setFetchedMeta] = useState<DocTypeMeta | null>(null);
  const [savedViews, setSavedViews] = useState<SavedCalendarView[]>([]);
  const [deskCalendar, setDeskCalendar] = useState<DeskCalendarSettings | null>(null);
  const [activeViewName, setActiveViewName] = useState<string | null>(null);
  const [selectedDateField, setSelectedDateField] = useState<string | undefined>(fieldToDate);
  const [configReady, setConfigReady] = useState(false);

  const [visibleMonth, setVisibleMonth] = useState<Date>(() => new Date());
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [events, setEvents] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const effectiveMeta = propMeta !== undefined ? propMeta : fetchedMeta;

  // Stabilize list filters so inline array props from parents never trigger infinite reloads.
  const filtersKey = useMemo(() => JSON.stringify(filters ?? []), [filters]);
  const frappeFilters = useMemo<FrappeFilter[]>(() => {
    const parsed = JSON.parse(filtersKey) as ListFilter[];
    return parsed.map((f) => [f.fieldname, f.operator, f.value]);
  }, [filtersKey]);

  // Bootstrap metadata (when not preloaded) and saved Desk Calendar Views.
  useEffect(() => {
    let cancelled = false;
    setConfigReady(false);
    setActiveViewName(null);
    setSelectedDateField(fieldToDate);
    setSelectedDate(undefined);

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

      const viewsPromise = fetchSavedCalendarViews(doctype).then((rows) =>
        rows.filter(
          (v): v is SavedCalendarView =>
            Boolean(v) &&
            typeof v.name === 'string' &&
            v.name.trim().length > 0 &&
            typeof v.start_date_field === 'string' &&
            v.start_date_field.trim().length > 0
        )
      );

      const [loadedMeta, views] = await Promise.all([metaPromise, viewsPromise]);
      if (cancelled) return;

      if (loadedMeta && isDeskRuntimeEnabled()) {
        ensureDeskRuntimeInstalled();
        registerDocTypeMeta(loadedMeta);
        if (loadedMeta.__calendar_js) {
          evaluateDeskScript(loadedMeta.__calendar_js, `${doctype}.__calendar_js`, 'doctype_js', doctype);
        }
        const registeredCal = getOrCreateFrappeRuntime().views.calendar[doctype] as
          | DeskCalendarSettings
          | undefined;
        setDeskCalendar(registeredCal ?? null);
      } else {
        setDeskCalendar(null);
      }

      if (propMeta === undefined) {
        setFetchedMeta(loadedMeta);
      }
      setSavedViews(views);
      if (!fieldToDate && views.length > 0) {
        setActiveViewName(views[0].name);
      }
      setConfigReady(true);
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [doctype, fieldToDate, propMeta]);

  const activeSavedView = useMemo(
    () => (activeViewName ? savedViews.find((v) => v.name === activeViewName) ?? null : null),
    [savedViews, activeViewName]
  );

  // Resolve active CalendarConfig, preserving explicit `fieldToDate` even when meta is absent.
  const config = useMemo<CalendarConfig>(() => {
    const resolved = resolveCalendarConfig(effectiveMeta, {
      savedViews,
      activeView: activeSavedView,
      preferredStartField: selectedDateField,
      deskCalendar,
    });

    if (!activeSavedView && selectedDateField && resolved.startField !== selectedDateField) {
      const hasOption = resolved.candidateDateFields.some(
        (f) => f.fieldname === selectedDateField
      );
      const candidateDateFields: CalendarDateFieldOption[] = hasOption
        ? resolved.candidateDateFields
        : [
            { fieldname: selectedDateField, label: selectedDateField, fieldtype: 'Date' },
            ...resolved.candidateDateFields,
          ];
      return {
        ...resolved,
        startField: selectedDateField,
        endField: undefined,
        candidateDateFields,
      };
    }

    return resolved;
  }, [effectiveMeta, savedViews, activeSavedView, selectedDateField, deskCalendar]);

  const hasStatusField = useMemo(
    () => Boolean(effectiveMeta?.fields?.some((f) => f.fieldname === 'status')),
    [effectiveMeta]
  );

  const stateColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const state of effectiveMeta?.states ?? []) {
      if (state.title && state.color) {
        map.set(state.title, state.color);
      }
    }
    return map;
  }, [effectiveMeta]);

  const { monthStart, monthEnd, firstDay, lastDay } = useMemo(
    () => getMonthBounds(visibleMonth),
    [visibleMonth]
  );

  const loadEvents = useCallback(async () => {
    if (!configReady) return;
    setLoading(true);
    setError(null);
    const client = getFrappeClient();

    try {
      const eventsMethod = config.getEventsMethod || 'frappe.desk.calendar.get_events';
      const rawEvents = await client.call<Record<string, unknown>[]>(
        eventsMethod,
        {
          doctype,
          start: monthStart,
          end: monthEnd,
          field_map: {
            start: config.startField,
            end: config.endField || config.startField,
            title: config.subjectField,
          },
          filters: frappeFilters,
        }
      );

      if (!Array.isArray(rawEvents)) {
        throw new Error('Unexpected calendar.get_events response shape');
      }

      setEvents(rawEvents);
    } catch {
      // Fallback to `getList` when `get_events` is unsupported, unauthorized, or fails on custom fields.
      try {
        const fields = Array.from(
          new Set(
            [
              'name',
              'modified',
              config.startField,
              config.endField,
              config.subjectField,
              hasStatusField ? 'status' : undefined,
            ].filter((f): f is string => Boolean(f))
          )
        );
        const mergedFilters: FrappeFilter[] = [
          ...frappeFilters,
          [config.startField, 'between', [monthStart, monthEnd]],
        ];

        const { rows } = await client.getList<Record<string, unknown>>({
          doctype,
          fields,
          filters: mergedFilters,
          pageLength: 100,
          orderBy: `${config.startField} desc`,
        });

        setEvents(Array.isArray(rows) ? rows : []);
      } catch (fallbackErr) {
        setEvents([]);
        setError(
          fallbackErr instanceof Error ? fallbackErr.message : 'Failed to load calendar events'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [
    configReady,
    doctype,
    monthStart,
    monthEnd,
    config.startField,
    config.endField,
    config.subjectField,
    config.getEventsMethod,
    frappeFilters,
    hasStatusField,
  ]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    const handleMutation = (payload: { doctype: string }) => {
      if (payload.doctype !== doctype) return;
      void loadEvents();
    };
    const unsubSaved = EventBus.on('doc:saved', handleMutation);
    const unsubDeleted = EventBus.on('doc:deleted', handleMutation);
    return () => {
      unsubSaved();
      unsubDeleted();
    };
  }, [doctype, loadEvents]);

  const normalizedEvents = useMemo(
    () => events.map((evt) => normalizeEvent(evt, config)),
    [events, config]
  );

  // Build deduplicated list of days that contain at least one event (supporting multi-day spans).
  const eventDates = useMemo<Date[]>(() => {
    const seen = new Set<string>();
    const dates: Date[] = [];
    const windowStartMs = firstDay.getTime() - 7 * MS_PER_DAY;
    const windowEndMs = lastDay.getTime() + 7 * MS_PER_DAY;

    for (const item of normalizedEvents) {
      if (!item.startDate || !item.endDate) continue;
      const startMs = item.startDate.getTime();
      const endMs = item.endDate.getTime();
      const spanDays = Math.round((endMs - startMs) / MS_PER_DAY);

      const iterStartMs = spanDays > MAX_UNCLAMPED_SPAN_DAYS ? Math.max(startMs, windowStartMs) : startMs;
      const iterEndMs = spanDays > MAX_UNCLAMPED_SPAN_DAYS ? Math.min(endMs, windowEndMs) : endMs;

      for (let ms = iterStartMs; ms <= iterEndMs; ms += MS_PER_DAY) {
        const d = new Date(ms);
        const key = toIsoDate(d);
        if (!seen.has(key)) {
          seen.add(key);
          dates.push(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
        }
      }
    }
    return dates;
  }, [normalizedEvents, firstDay, lastDay]);

  const filteredEvents = useMemo(() => {
    if (!selectedDate) return normalizedEvents;
    const targetMs = new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth(),
      selectedDate.getDate()
    ).getTime();

    return normalizedEvents.filter((item) => {
      if (!item.startDate || !item.endDate) return false;
      return item.startDate.getTime() <= targetMs && targetMs <= item.endDate.getTime();
    });
  }, [normalizedEvents, selectedDate]);

  const selectValue =
    config.isSavedView && config.viewName
      ? `view:${config.viewName}`
      : `field:${config.startField}`;

  const handleSelectorChange = useCallback((value: string) => {
    if (value.startsWith('view:')) {
      setActiveViewName(value.slice('view:'.length));
      setSelectedDateField(undefined);
    } else if (value.startsWith('field:')) {
      setActiveViewName(null);
      setSelectedDateField(value.slice('field:'.length));
    }
  }, []);

  const monthHeading = visibleMonth.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className={cn(embedded ? 'flex w-full flex-col gap-4' : 'flex w-full flex-col gap-6 p-4 md:p-6')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded ? (
          <div className="flex items-center gap-3">
            <CalendarIcon className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight">{doctype} Calendar</h1>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarIcon className="h-4 w-4 text-primary" />
            <span>{monthHeading}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Select value={selectValue} onValueChange={handleSelectorChange}>
            <SelectTrigger
              aria-label="Calendar view or date field"
              className="h-9 w-[220px] text-xs"
            >
              <SelectValue placeholder="Select date field" />
            </SelectTrigger>
            <SelectContent>
              {config.savedViews.length > 0 && (
                <SelectGroup>
                  <SelectLabel className="text-xs">Saved Views</SelectLabel>
                  {config.savedViews.map((view) => (
                    <SelectItem key={`view:${view.name}`} value={`view:${view.name}`}>
                      {view.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              <SelectGroup>
                <SelectLabel className="text-xs">Date Field</SelectLabel>
                {config.candidateDateFields.map((field) => (
                  <SelectItem key={`field:${field.fieldname}`} value={`field:${field.fieldname}`}>
                    {field.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          {selectedDate && (
            <Button variant="ghost" size="sm" onClick={() => setSelectedDate(undefined)}>
              <Filter className="h-4 w-4 mr-1" /> Show All Dates
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadEvents()}
            disabled={loading}
            aria-label="Refresh calendar"
          >
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', loading && 'animate-spin')} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-4 flex justify-center items-start">
          <Calendar
            mode="single"
            month={visibleMonth}
            onMonthChange={setVisibleMonth}
            selected={selectedDate}
            onSelect={setSelectedDate}
            modifiers={{ hasEvent: eventDates }}
            modifiersClassNames={{
              hasEvent: 'font-semibold underline decoration-primary decoration-2 underline-offset-4',
            }}
            className="rounded-md border"
          />
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="border-b flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-semibold">
              {selectedDate
                ? `Events for ${formatDate(selectedDate)}`
                : `Events — ${monthHeading}`}
            </CardTitle>
            <Badge variant="secondary">{filteredEvents.length}</Badge>
          </CardHeader>
          <CardContent className="p-6">
            {loading ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                Loading calendar data...
              </div>
            ) : error ? (
              <div className="py-12 text-center text-sm text-destructive">{error}</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredEvents.map((item) => {
                  const formattedStart = item.rawStart ? formatDate(item.rawStart) : '-';
                  const formattedEnd = item.rawEnd ? formatDate(item.rawEnd) : undefined;
                  const dateRangeText =
                    formattedEnd && formattedEnd !== '-' && formattedEnd !== formattedStart
                      ? `${formattedStart} – ${formattedEnd}`
                      : formattedStart;
                  const indicator = item.status ? stateColorMap.get(item.status) : undefined;

                  const titleNode = onSelectRecord ? (
                    <span className="font-semibold text-sm text-primary block truncate">
                      {item.subject}
                    </span>
                  ) : (
                    <Link
                      to={`/doctype/${doctype}/${item.docName}`}
                      className="font-semibold text-sm text-primary hover:underline block truncate"
                    >
                      {item.subject}
                    </Link>
                  );

                  const cardBody = (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {titleNode}
                          {item.subject !== item.docName && (
                            <p className="text-xs text-muted-foreground truncate mt-0.5">
                              {item.docName}
                            </p>
                          )}
                        </div>
                        {item.status && (
                          <StatusBadge indicator={indicator} className="shrink-0">
                            {item.status}
                          </StatusBadge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-2">{dateRangeText}</p>
                    </>
                  );

                  if (onSelectRecord) {
                    return (
                      <button
                        key={item.docName}
                        type="button"
                        onClick={() => onSelectRecord(item.docName)}
                        className="w-full text-left p-4 border rounded-xl bg-card hover:shadow-md transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {cardBody}
                      </button>
                    );
                  }

                  return (
                    <div
                      key={item.docName}
                      className="p-4 border rounded-xl bg-card hover:shadow-md transition-shadow"
                    >
                      {cardBody}
                    </div>
                  );
                })}
                {!filteredEvents.length && (
                  <div className="col-span-full py-12 text-center text-sm text-muted-foreground">
                    No events found for selected period
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
