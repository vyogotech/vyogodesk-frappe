// Theme-driven shadcn chart color palette (`--chart-1` .. `--chart-8` defined in `src/index.css`).
//
// Deliberately ignores legacy Frappe Desk hex/preset colors (`doc.color`, `custom_options.colors`,
// `y_axis[].color`, and report-supplied `colors`) so every chart uses our cohesive, accessible
// shadcn light/dark token palette and respects brand theme overrides cleanly.

export const SHADCN_CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
  'hsl(var(--chart-6))',
  'hsl(var(--chart-7))',
  'hsl(var(--chart-8))',
] as const;

export interface ChartColorSources {
  color?: unknown;
  custom_options?: unknown;
  y_axis?: unknown;
}

/**
 * Returns `seriesCount` CSS token colors cycling through `SHADCN_CHART_COLORS`.
 * Keeps the `(chartDoc, seriesCount, reportColors?)` signature for compatibility with callers,
 * while consistently using theme tokens instead of legacy Desk hex codes.
 */
export function resolveSeriesColors(
  _chartDoc: ChartColorSources | null | undefined,
  seriesCount: number,
  _reportColors?: unknown
): string[] {
  return Array.from({ length: Math.max(seriesCount, 0) }, (_, i) => {
    return SHADCN_CHART_COLORS[i % SHADCN_CHART_COLORS.length];
  });
}
