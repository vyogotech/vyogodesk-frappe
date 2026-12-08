/**
 * Single mapping from Frappe indicator colour names and `docstatus` to design-token classes.
 * Every class string here is a literal so Tailwind's content scanner picks it up; colours come
 * from the `--success` / `--warning` / `--info` / `--indicator-*` tokens in index.css, so a
 * theme re-skins every badge without touching component code.
 */

/** Semantic status tones. `danger` maps to `--destructive`, `neutral` to `--muted-foreground`. */
export type StatusTone = 'success' | 'warning' | 'info' | 'danger' | 'neutral';

/** Frappe Desk indicator palette, each backed by an `--indicator-<name>` token. */
export const INDICATOR_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'cyan',
  'purple',
  'pink',
  'gray',
] as const;

export type IndicatorColor = (typeof INDICATOR_COLORS)[number];

const INDICATOR_CLASS_MAP: Record<IndicatorColor, string> = {
  red: 'text-indicator-red bg-indicator-red/10 border-indicator-red/30',
  orange: 'text-indicator-orange bg-indicator-orange/10 border-indicator-orange/30',
  yellow: 'text-indicator-yellow bg-indicator-yellow/10 border-indicator-yellow/30',
  green: 'text-indicator-green bg-indicator-green/10 border-indicator-green/30',
  blue: 'text-indicator-blue bg-indicator-blue/10 border-indicator-blue/30',
  cyan: 'text-indicator-cyan bg-indicator-cyan/10 border-indicator-cyan/30',
  purple: 'text-indicator-purple bg-indicator-purple/10 border-indicator-purple/30',
  pink: 'text-indicator-pink bg-indicator-pink/10 border-indicator-pink/30',
  gray: 'text-indicator-gray bg-indicator-gray/10 border-indicator-gray/30',
};

/** Other spellings Desk / app code uses for the same palette entries. */
const INDICATOR_ALIASES: Readonly<Record<string, IndicatorColor>> = {
  grey: 'gray',
  darkgrey: 'gray',
  'dark-grey': 'gray',
  'dark-gray': 'gray',
  black: 'gray',
  'light-blue': 'cyan',
  'light-grey': 'gray',
  'light-gray': 'gray',
  sky: 'cyan',
  amber: 'yellow',
};

const TONE_CLASS_MAP: Record<StatusTone, string> = {
  success: 'text-success bg-success/10 border-success/30',
  warning: 'text-warning bg-warning/10 border-warning/30',
  info: 'text-info bg-info/10 border-info/30',
  danger: 'text-destructive bg-destructive/10 border-destructive/30',
  neutral: 'text-muted-foreground bg-background border-border',
};

function isIndicatorColor(value: string): value is IndicatorColor {
  return (INDICATOR_COLORS as readonly string[]).includes(value);
}

/**
 * Normalise a Frappe colour name (`"Light Blue"`, `"grey"`, `"Green"`) to a palette entry.
 * Unknown or empty names fall back to `gray`, matching Desk's neutral indicator.
 */
export function normalizeIndicatorColor(color?: string | null): IndicatorColor {
  const key = (color ?? '').trim().toLowerCase().replace(/\s+/g, '-');
  if (isIndicatorColor(key)) return key;
  return INDICATOR_ALIASES[key] ?? 'gray';
}

/** Badge classes (text, `/10` tint, `/30` border) for a Frappe indicator colour name. */
export function indicatorClasses(color?: string | null): string {
  return INDICATOR_CLASS_MAP[normalizeIndicatorColor(color)];
}

/** Badge classes (text, tint, border) for a semantic status tone. */
export function toneClasses(tone: StatusTone): string {
  return TONE_CLASS_MAP[tone];
}

/** Tone for a document's `docstatus`: Submitted → info, Cancelled → danger, Draft/other → neutral. */
export function docstatusTone(docstatus?: number | null): StatusTone {
  if (docstatus === 1) return 'info';
  if (docstatus === 2) return 'danger';
  return 'neutral';
}
