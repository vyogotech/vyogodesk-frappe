import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar as CalendarIcon, Clock, ExternalLink, Plus } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Calendar } from '../ui/calendar';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Skeleton } from '../ui/skeleton';
import {
  eventCoversDate,
  formatEventTimeRange,
  getMonthRange,
  parseIsoDateOnly,
  toIsoDateString,
  type PersonalEventItem,
} from '../../lib/api/personalDashboard';
import { useMonthEvents } from '../../lib/query/personalDashboardHooks';

export interface PersonalDashboardCalendarProps {
  onSelectEvent: (eventName: string) => void;
  onCreateEvent: (prefillDate: string) => void;
}

function getDatesWithEvents(events: readonly PersonalEventItem[], visibleMonth: Date): Date[] {
  if (events.length === 0) return [];
  const { monthStart, monthEnd } = getMonthRange(visibleMonth);
  const startCursor = parseIsoDateOnly(monthStart);
  const endCursor = parseIsoDateOnly(monthEnd);
  if (!startCursor || !endCursor) return [];

  const marked: Date[] = [];
  const cursor = new Date(startCursor);
  while (cursor <= endCursor) {
    const iso = toIsoDateString(cursor);
    if (events.some((evt) => eventCoversDate(evt, iso))) {
      marked.push(new Date(cursor));
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return marked;
}

export const PersonalDashboardCalendar: React.FC<PersonalDashboardCalendarProps> = ({
  onSelectEvent,
  onCreateEvent,
}) => {
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [visibleMonth, setVisibleMonth] = useState<Date>(() => new Date());

  const { data: events = [], isLoading, isError } = useMonthEvents(visibleMonth);

  const todayIso = toIsoDateString(new Date());
  const selectedIso = toIsoDateString(selectedDate);
  const isToday = selectedIso === todayIso;

  const eventDates = useMemo(
    () => getDatesWithEvents(events, visibleMonth),
    [events, visibleMonth]
  );

  const dayEvents = useMemo(
    () => events.filter((evt) => eventCoversDate(evt, selectedIso)),
    [events, selectedIso]
  );

  const selectedLabel = isToday
    ? 'Today'
    : selectedDate.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });

  return (
    <Card className="border shadow-sm flex flex-col xl:h-full xl:min-h-0">
      <CardHeader className="px-4 py-3 flex flex-row items-center justify-between gap-2 space-y-0 shrink-0">
        <div className="min-w-0">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <CalendarIcon className="size-4 text-primary shrink-0" />
            <span>Calendar &amp; Events</span>
          </CardTitle>
          <CardDescription className="text-xs">
            {selectedLabel} · {dayEvents.length} {dayEvents.length === 1 ? 'event' : 'events'}
          </CardDescription>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isToday && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => {
                const now = new Date();
                setSelectedDate(now);
                setVisibleMonth(now);
              }}
            >
              Today
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            onClick={() => onCreateEvent(`${selectedIso} 09:00:00`)}
          >
            <Plus className="size-3.5" />
            <span>Event</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            asChild
          >
            <Link
              to="/doctype/Event/calendar"
              aria-label="Open Full Calendar"
              title="Open Full Calendar"
            >
              <ExternalLink className="size-3.5" />
            </Link>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="px-4 pb-4 pt-0 flex flex-col flex-1 min-h-0 gap-3">
        <div className="flex justify-center rounded-lg border border-border/70 bg-muted/20 py-1 shrink-0">
          <Calendar
            mode="single"
            selected={selectedDate}
            onSelect={(date) => date && setSelectedDate(date)}
            month={visibleMonth}
            onMonthChange={setVisibleMonth}
            modifiers={{ hasEvent: eventDates }}
            modifiersClassNames={{
              hasEvent:
                'relative after:pointer-events-none after:absolute after:bottom-0.5 after:left-1/2 after:-translate-x-1/2 after:size-1 after:rounded-full after:bg-primary',
            }}
            className="p-1.5 [--cell-size:1.85rem]"
            classNames={{
              month: 'flex w-full flex-col gap-2',
              week: 'mt-1 flex w-full',
            }}
          />
        </div>

        <div className="flex flex-col flex-1 min-h-0 gap-2">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground shrink-0">
            <span>Agenda for {selectedLabel}</span>
            {dayEvents.length > 0 && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                {dayEvents.length}
              </Badge>
            )}
          </div>

          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : isError ? (
            <p className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
              Calendar events unavailable for your current permissions.
            </p>
          ) : dayEvents.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-3 text-center space-y-2">
              <p className="text-xs text-muted-foreground">No events scheduled for {selectedLabel}.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1"
                onClick={() => onCreateEvent(`${selectedIso} 09:00:00`)}
              >
                <Plus className="size-3" />
                <span>Schedule event</span>
              </Button>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
              {dayEvents.map((evt) => (
                <button
                  key={evt.name}
                  type="button"
                  onClick={() => onSelectEvent(evt.name)}
                  className="w-full text-left flex items-start gap-2.5 rounded-lg border border-border/70 bg-card p-2 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className="mt-0.5 h-7 w-1 shrink-0 rounded-full bg-primary"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-foreground">
                        {evt.subject}
                      </span>
                      {evt.event_type && (
                        <Badge variant="outline" className="shrink-0 text-[10px] py-0 font-normal">
                          {evt.event_type}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Clock className="size-3 shrink-0" />
                      <span>{formatEventTimeRange(evt)}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
