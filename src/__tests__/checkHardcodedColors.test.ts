// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const SCRIPT = resolve(import.meta.dirname, '../../scripts/check-hardcoded-colors.mjs');
const dirs: string[] = [];

/** Create a temp source tree from `{ relativePath: contents }` and run the guardrail on it. */
function runOn(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'lint-colors-'));
  dirs.push(root);
  for (const [rel, contents] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, contents);
  }
  const res = spawnSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' });
  return { status: res.status, output: `${res.stdout}${res.stderr}` };
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('scripts/check-hardcoded-colors.mjs', () => {
  it('passes token-only code', () => {
    const res = runOn({
      'views/A.tsx': 'const c = "bg-primary text-success bg-indicator-red/10 border-warning/30 text-white-ish";',
    });
    expect(res.status).toBe(0);
  });

  it('fails on palette classes, including variants, opacity and white/black', () => {
    const res = runOn({
      'views/A.tsx': [
        'const a = "hover:bg-blue-700";',
        'const b = "text-red-50/50 dark:text-amber-400";',
        'const c = "bg-white border-black from-sky-500";',
      ].join('\n'),
    });
    expect(res.status).toBe(1);
    for (const hit of [
      'views/A.tsx:1  bg-blue-700',
      'views/A.tsx:2  text-red-50/50',
      'views/A.tsx:2  text-amber-400',
      'views/A.tsx:3  bg-white',
      'views/A.tsx:3  border-black',
      'views/A.tsx:3  from-sky-500',
    ]) {
      expect(res.output).toContain(hit);
    }
  });

  it('ignores shadcn components/ui, tests, and allowlisted PrintPreview paper colours', () => {
    const res = runOn({
      'components/ui/dialog.tsx': 'const o = "bg-black/80";',
      'components/__tests__/X.test.tsx': 'expect(el).not.toHaveClass("bg-blue-600");',
      'lib/x.spec.ts': 'const s = "text-gray-500";',
      'components/print/PrintPreview.tsx': 'const p = "bg-white text-black";',
    });
    expect(res.status).toBe(0);
  });

  it('only allowlists the specific PrintPreview classes', () => {
    const res = runOn({ 'components/print/PrintPreview.tsx': 'const p = "bg-white text-gray-500";' });
    expect(res.status).toBe(1);
    expect(res.output).toContain('text-gray-500');
    expect(res.output).not.toContain('PrintPreview.tsx:1  bg-white');
  });
});
