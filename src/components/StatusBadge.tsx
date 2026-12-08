import * as React from 'react';
import { cn } from '../lib/utils';
import { indicatorClasses, toneClasses, type StatusTone } from '../lib/indicator';

export interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Semantic tone (`success`, `warning`, `info`, `danger`, `neutral`). Defaults to `neutral`. */
  tone?: StatusTone;
  /** Frappe indicator colour name (`"green"`, `"Light Blue"`…). Takes precedence over `tone`. */
  indicator?: string | null;
}

/**
 * Pill badge coloured purely by design tokens — the shared renderer for document status,
 * DocType `states` colours and list indicators, so themes re-skin every status consistently.
 */
export const StatusBadge = React.forwardRef<HTMLSpanElement, StatusBadgeProps>(
  ({ tone = 'neutral', indicator, className, ...props }, ref) => (
    <span
      ref={ref}
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-normal',
        indicator ? indicatorClasses(indicator) : toneClasses(tone),
        className
      )}
      {...props}
    />
  )
);
StatusBadge.displayName = 'StatusBadge';
