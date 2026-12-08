#!/usr/bin/env node
// Guardrail: fails when hardcoded Tailwind palette colours (`bg-blue-600`, `text-gray-500`,
// `bg-white`, …) appear in app code. Colours must come from design tokens (`bg-primary`,
// `text-success`, `bg-indicator-red/10`, …) so themes re-skin every screen — see docs/theming.md.
//
// Usage: node scripts/check-hardcoded-colors.mjs [rootDir]   (rootDir defaults to ./src)
// Scope: *.ts/tsx/js/jsx under rootDir, excluding shadcn-generated `components/ui/**` (kept as
// upstream so `npx shadcn` updates merge cleanly) and test files.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|' +
  'indigo|violet|purple|fuchsia|pink|rose';
const PREFIX =
  'bg|text|border(?:-[trblxy])?|ring(?:-offset)?|outline|from|via|to|fill|stroke|divide|' +
  'placeholder|caret|accent|decoration|shadow';

/** Matches e.g. `bg-blue-600`, `hover:text-red-50/50`, `border-gray-200`, `bg-white`, `text-black`. */
const COLOR_RE = new RegExp(
  `(?<![\\w-])(?:${PREFIX})-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?:\\/\\d{1,3})?(?![\\w-])`,
  'g'
);

/** Intentional exceptions: path (relative to rootDir, `/`-separated) → allowed classes. */
const ALLOWLIST = {
  // Printed paper is always white with black ink, regardless of the app theme.
  'components/print/PrintPreview.tsx': ['bg-white', 'text-black'],
};

const SOURCE_EXT = /\.(?:tsx?|jsx?)$/;
const TEST_FILE = /\.(?:test|spec)\.[jt]sx?$/;
const EXCLUDED_DIRS = new Set(['node_modules', '__tests__']);

function* walk(dir, rootDir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = relative(rootDir, full).split(sep).join('/');
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name) || rel === 'components/ui') continue;
      yield* walk(full, rootDir);
    } else if (SOURCE_EXT.test(entry.name) && !TEST_FILE.test(entry.name)) {
      yield { full, rel };
    }
  }
}

function main() {
  const rootDir = resolve(process.argv[2] ?? 'src');
  const violations = [];

  for (const { full, rel } of walk(rootDir, rootDir)) {
    const allowed = new Set(ALLOWLIST[rel] ?? []);
    readFileSync(full, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const [match] of line.matchAll(COLOR_RE)) {
          if (!allowed.has(match)) violations.push(`${rel}:${i + 1}  ${match}`);
        }
      });
  }

  if (violations.length > 0) {
    console.error(`Hardcoded palette colours found (${violations.length}):\n`);
    for (const v of violations) console.error(`  ${v}`);
    console.error(
      `\nUse design tokens instead (bg-primary, text-muted-foreground, text-success, ` +
        `bg-warning/10, StatusBadge indicator="green", …) — see docs/theming.md.`
    );
    process.exit(1);
  }
  console.log('lint:colors — no hardcoded palette colours outside components/ui.');
}

main();
