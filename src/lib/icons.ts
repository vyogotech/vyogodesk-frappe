// Resolves a Frappe `Icon`-fieldtype value (kebab-case, e.g. "shopping-cart", "building-2",
// or Frappe v16's "calculator-duotone" / "code-app-soft") to its lucide-react component.
// Frappe's Icon field picker uses lucide's icon names verbatim (kebab-cased) plus a small set
// of custom Frappe aliases; lucide-react's `icons` registry is keyed PascalCase ("ShoppingCart").

import { icons, FileText, type LucideIcon } from 'lucide-react';

const FRAPPE_ICON_ALIASES: Record<string, keyof typeof icons> = {
  'building-complex': 'Building2',
  'code-app': 'Hammer',
  'asset-hand': 'Archive',
  'automation-cycle': 'Repeat',
  'contacts-cards': 'Contact',
  'data-table': 'Database',
  'email-envelope': 'Mail',
  'geo-globe': 'Globe',
  'integrations-puzzle': 'Cable',
  'printing-printer': 'Printer',
  'gantt-chart': 'FolderKanban',
  'quality-seal': 'ShieldCheck',
  'storefront': 'Store',
  'shelf-rack': 'Package',
  'system-monitor': 'MonitorCheck',
  'website-browser': 'AppWindow',
  'workflow-builder': 'GitBranch',
  'sliders': 'SlidersHorizontal',
  'assets': 'Archive',
};

function toPascalCase(kebab: string): string {
  return kebab
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

export function resolveLucideIcon(iconName: string | undefined, fallback: LucideIcon = FileText): LucideIcon {
  if (!iconName) return fallback;
  const trimmed = iconName.trim();
  if (!trimmed) return fallback;

  // Strip Frappe v16 icon style suffixes like `-duotone` or `-soft` if present.
  const normalized = trimmed.replace(/-(duotone|soft)$/i, '');

  const exactKey = toPascalCase(trimmed) as keyof typeof icons;
  if (icons[exactKey]) return icons[exactKey];

  const normalizedKey = toPascalCase(normalized) as keyof typeof icons;
  if (icons[normalizedKey]) return icons[normalizedKey];

  const aliasKey = FRAPPE_ICON_ALIASES[normalized];
  if (aliasKey && icons[aliasKey]) return icons[aliasKey];

  return fallback;
}
