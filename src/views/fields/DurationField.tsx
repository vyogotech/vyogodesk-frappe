import React, { useState } from 'react';
import { Timer } from 'lucide-react';
import type { FieldRendererProps } from '../../core/types';
import { cn } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';

export interface DurationParts {
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;

/** Breaks an integer total-seconds value into non-negative days/hours/minutes/seconds parts. */
export function secondsToDurationParts(totalSeconds?: number | null): DurationParts {
    const safeTotal =
        typeof totalSeconds === 'number' && Number.isFinite(totalSeconds) && totalSeconds > 0
            ? Math.floor(totalSeconds)
            : 0;

    const days = Math.floor(safeTotal / SECONDS_PER_DAY);
    const remAfterDays = safeTotal % SECONDS_PER_DAY;
    const hours = Math.floor(remAfterDays / SECONDS_PER_HOUR);
    const remAfterHours = remAfterDays % SECONDS_PER_HOUR;
    const minutes = Math.floor(remAfterHours / SECONDS_PER_MINUTE);
    const seconds = remAfterHours % SECONDS_PER_MINUTE;

    return { days, hours, minutes, seconds };
}

/** Converts days/hours/minutes/seconds parts into canonical integer seconds. */
export function durationPartsToSeconds(parts: DurationParts): number {
    const clamp = (n: number) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
    return (
        clamp(parts.days) * SECONDS_PER_DAY +
        clamp(parts.hours) * SECONDS_PER_HOUR +
        clamp(parts.minutes) * SECONDS_PER_MINUTE +
        clamp(parts.seconds)
    );
}

/** Formats integer seconds as a Frappe Desk duration summary (e.g. `1d 2h 30m` or `0s`). */
export function formatDuration(totalSeconds?: number | null): string {
    const { days, hours, minutes, seconds } = secondsToDurationParts(totalSeconds);
    const tokens: string[] = [];
    if (days > 0) tokens.push(`${days}d`);
    if (hours > 0) tokens.push(`${hours}h`);
    if (minutes > 0) tokens.push(`${minutes}m`);
    if (seconds > 0 || tokens.length === 0) tokens.push(`${seconds}s`);
    return tokens.join(' ');
}

/**
 * Frappe `Duration` field renderer storing canonical integer seconds and editing via
 * a Days / Hours / Minutes / Seconds popover.
 */
export const DurationField: React.FC<FieldRendererProps<number>> = ({
    field,
    value,
    onChange,
    disabled,
    error,
}) => {
    const [open, setOpen] = useState(false);
    const isDisabled = Boolean(disabled || field.read_only);
    const totalSeconds =
        typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    const parts = secondsToDurationParts(totalSeconds);

    const handlePartChange = (unit: keyof DurationParts, raw: string) => {
        const parsed = raw === '' ? 0 : parseInt(raw, 10);
        const safe = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
        const next: DurationParts = { ...parts, [unit]: safe };
        onChange(durationPartsToSeconds(next));
    };

    return (
        <Popover open={open} onOpenChange={(next) => !isDisabled && setOpen(next)}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    disabled={isDisabled}
                    aria-label={field.label || field.fieldname}
                    className={cn(
                        'h-control w-full justify-between bg-background px-3 text-left font-normal',
                        totalSeconds === 0 && 'text-muted-foreground',
                        error && 'border-destructive focus-visible:ring-destructive'
                    )}
                >
                    <span className="truncate">{formatDuration(totalSeconds)}</span>
                    <Timer className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-3" align="start">
                <div className="grid grid-cols-4 gap-2">
                    {(
                        [
                            { key: 'days', label: 'Days' },
                            { key: 'hours', label: 'Hours' },
                            { key: 'minutes', label: 'Minutes' },
                            { key: 'seconds', label: 'Seconds' },
                        ] as const
                    ).map(({ key, label }) => (
                        <div key={key} className="space-y-1">
                            <label
                                htmlFor={`${field.fieldname}-${key}`}
                                className="block text-[11px] font-medium text-muted-foreground"
                            >
                                {label}
                            </label>
                            <Input
                                id={`${field.fieldname}-${key}`}
                                type="number"
                                min={0}
                                step={1}
                                aria-label={label}
                                value={parts[key]}
                                onChange={(e) => handlePartChange(key, e.target.value)}
                                disabled={isDisabled}
                                className="h-8 px-2 text-xs"
                            />
                        </div>
                    ))}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-border pt-2">
                    <span className="text-xs text-muted-foreground">
                        {formatDuration(totalSeconds)}
                    </span>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                        disabled={isDisabled || totalSeconds === 0}
                        onClick={() => onChange(0)}
                    >
                        Clear
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
};
