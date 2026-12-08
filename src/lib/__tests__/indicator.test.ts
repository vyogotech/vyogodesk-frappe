import { describe, it, expect } from 'vitest';
import {
  INDICATOR_COLORS,
  docstatusTone,
  indicatorClasses,
  normalizeIndicatorColor,
  toneClasses,
  type StatusTone,
} from '../indicator';

describe('indicatorClasses', () => {
  it.each(INDICATOR_COLORS)('maps "%s" to its --indicator token text/tint/border classes', (color) => {
    expect(indicatorClasses(color)).toBe(
      `text-indicator-${color} bg-indicator-${color}/10 border-indicator-${color}/30`
    );
  });

  it.each([
    ['Green', 'green'],
    ['  RED ', 'red'],
    ['grey', 'gray'],
    ['darkgrey', 'gray'],
    ['black', 'gray'],
    ['Light Blue', 'cyan'],
    ['light-blue', 'cyan'],
    ['amber', 'yellow'],
  ])('normalises Desk spelling %j to %s', (input, expected) => {
    expect(normalizeIndicatorColor(input)).toBe(expected);
    expect(indicatorClasses(input)).toBe(indicatorClasses(expected));
  });

  it.each([undefined, null, '', 'chartreuse'])('falls back to gray for %j', (input) => {
    expect(normalizeIndicatorColor(input)).toBe('gray');
  });

  it('never emits hardcoded Tailwind palette classes', () => {
    for (const color of INDICATOR_COLORS) {
      expect(indicatorClasses(color)).not.toMatch(/-(?:\d{2,3})\b|white|black/);
    }
  });
});

describe('toneClasses', () => {
  it.each<[StatusTone, string]>([
    ['success', 'text-success bg-success/10 border-success/30'],
    ['warning', 'text-warning bg-warning/10 border-warning/30'],
    ['info', 'text-info bg-info/10 border-info/30'],
    ['danger', 'text-destructive bg-destructive/10 border-destructive/30'],
    ['neutral', 'text-muted-foreground bg-background border-border'],
  ])('maps %s to token classes', (tone, classes) => {
    expect(toneClasses(tone)).toBe(classes);
  });
});

describe('docstatusTone', () => {
  it.each<[number | null | undefined, StatusTone]>([
    [0, 'neutral'],
    [1, 'info'],
    [2, 'danger'],
    [undefined, 'neutral'],
    [null, 'neutral'],
    [7, 'neutral'],
  ])('docstatus %j -> %s', (docstatus, tone) => {
    expect(docstatusTone(docstatus)).toBe(tone);
  });
});
