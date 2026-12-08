import * as React from 'react';
import { Calendar as CalendarIcon, Clock, X } from 'lucide-react';
import type { DateRange, Matcher } from 'react-day-picker';

import { cn } from '../../lib/utils';
import { formatDate } from '../../lib/format/formatDate';
import { Button } from './button';
import { Calendar } from './calendar';
import { Input } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

const DEFAULT_START_MONTH = new Date(1920, 0, 1);
const DEFAULT_END_MONTH = new Date(2100, 11, 1);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function normalizeTimeToHms(time: string): string | null {
  const match = time.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = match[3] !== undefined ? Number(match[3]) : 0;
  if (h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) return null;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

/**
 * Safely parses `YYYY-MM-DD`, `YYYY-MM-DD HH:mm:ss`, or an ISO datetime string into a
 * local calendar `Date` (00:00:00 local time) without UTC midnight off-by-one shifts.
 */
export function parseIsoDate(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
  if (!isoMatch) return undefined;

  const year = Number(isoMatch[1]);
  const month = Number(isoMatch[2]);
  const day = Number(isoMatch[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;

  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return undefined;
  }
  return date;
}

/** Formats a local `Date` as canonical Frappe ISO `YYYY-MM-DD`. */
export function formatIsoDate(date: Date): string {
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats a local `Date` (and optional `HH:mm` or `HH:mm:ss` time override)
 * as canonical Frappe datetime `YYYY-MM-DD HH:mm:ss`.
 */
export function formatIsoDateTime(date: Date, time?: string): string {
  const datePart = formatIsoDate(date);
  const normalizedTime = time ? normalizeTimeToHms(time) : null;
  if (normalizedTime) {
    return `${datePart} ${normalizedTime}`;
  }
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${datePart} ${hh}:${mm}:${ss}`;
}

/** Extracts `HH:mm:ss` (or `HH:mm` when seconds are absent) from a Frappe datetime or time string. */
export function extractTimePart(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  const dtMatch = trimmed.match(/[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (dtMatch) {
    const hh = pad2(Number(dtMatch[1]));
    const mm = dtMatch[2];
    return dtMatch[3] !== undefined ? `${hh}:${mm}:${dtMatch[3]}` : `${hh}:${mm}`;
  }

  const timeOnlyMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/);
  if (timeOnlyMatch) {
    const hh = pad2(Number(timeOnlyMatch[1]));
    const mm = timeOnlyMatch[2];
    return timeOnlyMatch[3] !== undefined ? `${hh}:${mm}:${timeOnlyMatch[3]}` : `${hh}:${mm}`;
  }

  return '';
}

function isCalendarDateDisabled(
  date: Date,
  minDate?: Date,
  maxDate?: Date,
  disabledSet?: Set<string>
): boolean {
  const iso = formatIsoDate(date);
  if (minDate && iso < formatIsoDate(minDate)) return true;
  if (maxDate && iso > formatIsoDate(maxDate)) return true;
  if (disabledSet?.has(iso)) return true;
  return false;
}

function resolveCalendarBounds(minDate?: Date, maxDate?: Date): { startMonth: Date; endMonth: Date } {
  const startMonth =
    minDate && minDate < DEFAULT_START_MONTH
      ? new Date(minDate.getFullYear(), minDate.getMonth(), 1)
      : DEFAULT_START_MONTH;
  const endMonth =
    maxDate && maxDate > DEFAULT_END_MONTH
      ? new Date(maxDate.getFullYear(), maxDate.getMonth(), 1)
      : DEFAULT_END_MONTH;
  return { startMonth, endMonth };
}

export interface DatePickerProps {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: boolean;
  minDate?: Date;
  maxDate?: Date;
  disabledDates?: string[];
  clearable?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}

export function DatePicker({
  value,
  onChange,
  placeholder = 'Pick a date',
  disabled = false,
  error = false,
  minDate,
  maxDate,
  disabledDates,
  clearable = true,
  className,
  id,
  'aria-label': ariaLabel,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const selectedDate = React.useMemo(() => parseIsoDate(value), [value]);
  const [viewMonth, setViewMonth] = React.useState<Date>(() => selectedDate ?? new Date());

  React.useEffect(() => {
    if (open) {
      setViewMonth(selectedDate ?? new Date());
    }
  }, [open, selectedDate]);

  const parsedDisabledDates = React.useMemo(
    () =>
      (disabledDates ?? [])
        .map((iso) => parseIsoDate(iso))
        .filter((d): d is Date => d !== undefined),
    [disabledDates]
  );

  const disabledDateSet = React.useMemo(
    () => new Set(parsedDisabledDates.map((d) => formatIsoDate(d))),
    [parsedDisabledDates]
  );

  const disabledMatchers = React.useMemo<Matcher[] | undefined>(() => {
    const matchers: Matcher[] = [];
    if (minDate) matchers.push({ before: minDate });
    if (maxDate) matchers.push({ after: maxDate });
    if (parsedDisabledDates.length > 0) matchers.push(...parsedDisabledDates);
    return matchers.length > 0 ? matchers : undefined;
  }, [minDate, maxDate, parsedDisabledDates]);

  const { startMonth, endMonth } = React.useMemo(
    () => resolveCalendarBounds(minDate, maxDate),
    [minDate, maxDate]
  );

  const todayDisabled = isCalendarDateDisabled(new Date(), minDate, maxDate, disabledDateSet);

  const handleSelectToday = React.useCallback(() => {
    const today = new Date();
    if (isCalendarDateDisabled(today, minDate, maxDate, disabledDateSet)) return;
    onChange(formatIsoDate(today));
    setViewMonth(today);
    setOpen(false);
  }, [disabledDateSet, maxDate, minDate, onChange]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      handleSelectToday();
    }
  };

  const displayValue = selectedDate ? formatDate(value) : '';

  return (
    <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={ariaLabel}
          onKeyDown={handleTriggerKeyDown}
          className={cn(
            'h-control w-full justify-between bg-background px-3 text-left font-normal',
            !displayValue && 'text-muted-foreground',
            error && 'border-destructive focus-visible:ring-destructive',
            className
          )}
        >
          <span className="truncate">{displayValue || placeholder}</span>
          <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          captionLayout="dropdown"
          startMonth={startMonth}
          endMonth={endMonth}
          month={viewMonth}
          onMonthChange={setViewMonth}
          selected={selectedDate}
          disabled={disabledMatchers}
          onSelect={(date) => {
            if (date) {
              onChange(formatIsoDate(date));
              setOpen(false);
            } else if (selectedDate) {
              setOpen(false);
            }
          }}
        />
        <div className="flex items-center justify-between border-t border-border px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={disabled || todayDisabled}
            onClick={handleSelectToday}
          >
            Today
          </Button>
          {clearable && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              disabled={disabled || !value}
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export interface DateTimePickerProps {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: boolean;
  showSeconds?: boolean;
  clearable?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}

export function DateTimePicker({
  value,
  onChange,
  placeholder = 'Pick date & time',
  disabled = false,
  error = false,
  showSeconds = false,
  clearable = true,
  className,
  id,
  'aria-label': ariaLabel,
}: DateTimePickerProps) {
  const [open, setOpen] = React.useState(false);
  const selectedDate = React.useMemo(() => parseIsoDate(value), [value]);
  const existingTime = React.useMemo(() => extractTimePart(value), [value]);
  const [viewMonth, setViewMonth] = React.useState<Date>(() => selectedDate ?? new Date());

  React.useEffect(() => {
    if (open) {
      setViewMonth(selectedDate ?? new Date());
    }
  }, [open, selectedDate]);

  const timeInputValue = React.useMemo(() => {
    if (!existingTime) return '';
    const full = normalizeTimeToHms(existingTime);
    if (!full) return '';
    return showSeconds ? full : full.slice(0, 5);
  }, [existingTime, showSeconds]);

  const handleSelectNow = React.useCallback(() => {
    const now = new Date();
    onChange(formatIsoDateTime(now));
    setViewMonth(now);
    setOpen(false);
  }, [onChange]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      handleSelectNow();
    }
  };

  const handleDateSelect = (date: Date | undefined) => {
    if (!date) return;
    const preservedTime = existingTime || '00:00:00';
    onChange(formatIsoDateTime(date, preservedTime));
  };

  const handleTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = e.target.value;
    if (!nextTime) return;
    const baseDate = selectedDate ?? new Date();
    onChange(formatIsoDateTime(baseDate, nextTime));
  };

  const displayValue = React.useMemo(() => {
    if (!selectedDate) return '';
    const formattedDate = formatDate(value);
    if (!timeInputValue) return formattedDate;
    return `${formattedDate} ${timeInputValue}`;
  }, [selectedDate, timeInputValue, value]);

  return (
    <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={ariaLabel}
          onKeyDown={handleTriggerKeyDown}
          className={cn(
            'h-control w-full justify-between bg-background px-3 text-left font-normal',
            !displayValue && 'text-muted-foreground',
            error && 'border-destructive focus-visible:ring-destructive',
            className
          )}
        >
          <span className="truncate">{displayValue || placeholder}</span>
          <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          captionLayout="dropdown"
          startMonth={DEFAULT_START_MONTH}
          endMonth={DEFAULT_END_MONTH}
          month={viewMonth}
          onMonthChange={setViewMonth}
          selected={selectedDate}
          onSelect={handleDateSelect}
        />
        <div className="flex items-center gap-2 border-t border-border px-3 py-2">
          <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Input
            type="time"
            step={showSeconds ? 1 : 60}
            aria-label="Time"
            value={timeInputValue}
            onChange={handleTimeChange}
            disabled={disabled}
            className="h-8 text-xs"
          />
        </div>
        <div className="flex items-center justify-between border-t border-border px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={disabled}
            onClick={handleSelectNow}
          >
            Now
          </Button>
          {clearable && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              disabled={disabled || !value}
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export interface DateRangePickerProps {
  value?: [string, string] | null;
  onChange: (value: [string, string] | null) => void;
  placeholder?: string;
  disabled?: boolean;
  numberOfMonths?: number;
  className?: string;
  'aria-label'?: string;
}

function buildRangeFromValue(value?: [string, string] | null): DateRange | undefined {
  if (!value) return undefined;
  const from = parseIsoDate(value[0]);
  const to = parseIsoDate(value[1]);
  if (!from && !to) return undefined;
  return { from, to };
}

function shiftLocalDays(base: Date, deltaDays: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
}

export function DateRangePicker({
  value,
  onChange,
  placeholder = 'Pick date range',
  disabled = false,
  numberOfMonths = 2,
  className,
  'aria-label': ariaLabel,
}: DateRangePickerProps) {
  const [open, setOpen] = React.useState(false);
  const committedRange = React.useMemo(() => buildRangeFromValue(value), [value]);
  const [draftRange, setDraftRange] = React.useState<DateRange | undefined>(committedRange);
  const [viewMonth, setViewMonth] = React.useState<Date>(() => committedRange?.from ?? new Date());

  React.useEffect(() => {
    setDraftRange(committedRange);
  }, [committedRange]);

  React.useEffect(() => {
    if (open) {
      setDraftRange(committedRange);
      setViewMonth(committedRange?.from ?? new Date());
    }
  }, [open, committedRange]);

  const applyPreset = (from: Date, to: Date) => {
    const nextRange: [string, string] = [formatIsoDate(from), formatIsoDate(to)];
    setDraftRange({ from, to });
    setViewMonth(from);
    onChange(nextRange);
    setOpen(false);
  };

  const handleClear = () => {
    setDraftRange(undefined);
    onChange(null);
    setOpen(false);
  };

  const handleRangeSelect = (range: DateRange | undefined) => {
    setDraftRange(range);
    if (!range) {
      onChange(null);
      return;
    }
    if (range.from && range.to) {
      onChange([formatIsoDate(range.from), formatIsoDate(range.to)]);
      setOpen(false);
    }
  };

  const hasValue = Boolean(value?.[0] && value?.[1]);
  const displayValue = hasValue && value ? `${formatDate(value[0])} – ${formatDate(value[1])}` : '';

  return (
    <div className={cn('relative inline-flex w-full items-center', className)}>
      <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={ariaLabel}
            className={cn(
              'h-control w-full justify-between bg-background px-3 text-left font-normal',
              !displayValue && 'text-muted-foreground',
              !open && hasValue && !disabled && 'pr-9'
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{displayValue || placeholder}</span>
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <div className="flex flex-col sm:flex-row">
            <div className="flex flex-wrap gap-1 border-b border-border p-2 sm:w-36 sm:flex-col sm:border-b-0 sm:border-r">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 justify-start px-2 text-xs font-normal"
                onClick={() => {
                  const today = new Date();
                  applyPreset(today, today);
                }}
              >
                Today
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 justify-start px-2 text-xs font-normal"
                onClick={() => {
                  const today = new Date();
                  applyPreset(shiftLocalDays(today, -6), today);
                }}
              >
                Last 7 days
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 justify-start px-2 text-xs font-normal"
                onClick={() => {
                  const today = new Date();
                  const start = new Date(today.getFullYear(), today.getMonth(), 1);
                  const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
                  applyPreset(start, end);
                }}
              >
                This month
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 justify-start px-2 text-xs font-normal"
                onClick={() => {
                  const today = new Date();
                  applyPreset(shiftLocalDays(today, -29), today);
                }}
              >
                Last 30 days
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 justify-start px-2 text-xs font-normal text-muted-foreground hover:text-foreground sm:mt-auto"
                disabled={!hasValue && !draftRange?.from}
                onClick={handleClear}
              >
                Clear
              </Button>
            </div>
            <Calendar
              mode="range"
              resetOnSelect
              numberOfMonths={numberOfMonths}
              startMonth={DEFAULT_START_MONTH}
              endMonth={DEFAULT_END_MONTH}
              month={viewMonth}
              onMonthChange={setViewMonth}
              selected={draftRange}
              onSelect={handleRangeSelect}
            />
          </div>
        </PopoverContent>
      </Popover>
      {!open && hasValue && !disabled && (
        <button
          type="button"
          aria-label="Clear date range"
          onClick={(e) => {
            e.stopPropagation();
            handleClear();
          }}
          className="absolute right-2.5 inline-flex h-5 w-5 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
