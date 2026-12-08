import { describe, it, expect } from 'vitest';
import { resolveSeriesColors, SHADCN_CHART_COLORS } from '../chartColors';

describe('resolveSeriesColors', () => {
  it('uses shadcn CSS token colors in order', () => {
    expect(resolveSeriesColors({}, 3)).toEqual([
      SHADCN_CHART_COLORS[0],
      SHADCN_CHART_COLORS[1],
      SHADCN_CHART_COLORS[2],
    ]);
  });

  it('cycles through the shadcn token palette rather than running out', () => {
    const colors = resolveSeriesColors({}, SHADCN_CHART_COLORS.length + 2);
    expect(colors[SHADCN_CHART_COLORS.length]).toBe(SHADCN_CHART_COLORS[0]);
    expect(colors[SHADCN_CHART_COLORS.length + 1]).toBe(SHADCN_CHART_COLORS[1]);
  });

  it('ignores legacy Frappe Desk hex/preset colors from doc, custom_options, y_axis, and reports', () => {
    const colors = resolveSeriesColors(
      {
        color: '#4d4da8',
        custom_options: '{"colors":["#fc4f51","#78d6ff","#7575ff"]}',
        y_axis: [{ y_field: 'a', color: 'pink' }],
      },
      3,
      ['#ff5858', '#ffa00a', '#29cd42']
    );
    expect(colors).toEqual([
      SHADCN_CHART_COLORS[0],
      SHADCN_CHART_COLORS[1],
      SHADCN_CHART_COLORS[2],
    ]);
  });

  it('returns an empty list for a chart with no series', () => {
    expect(resolveSeriesColors({}, 0)).toEqual([]);
  });
});
