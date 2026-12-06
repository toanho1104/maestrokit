// Dart package / Flutter plugin support, AC9 (BR8) — mk-plan wording for Flutter plugins and pure Dart packages.
// Content checks by section + keywords, never whole sentences.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { planStructureItem } from '../helpers/content.js';
import { REPO_ROOT } from '../helpers/temp.js';

const MK_PLAN = 'shared/mk-plan/SKILL.md';
const read = async (rel: string): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}
const version = (text: string): string => /^version:\s*(\S+)\s*$/m.exec(text)?.[1] ?? '';
const parts = (v: string): number[] => v.split('.').map(Number);
const greater = (a: number[], b: number[]): boolean => {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
};

describe('mk-plan — Dart package and Flutter plugin (BR8, AC9)', () => {
  // Removed for git-required init (stack profiles removed): "a Dart package installs with `dart pub add` (mk-plan or the Dart profile)" — the Dart
  // profile is deleted; the install command comes from config.yml `commands.install`.

  // Changed in stack-free core (AC7, BR6): mk-plan's test-setup check is stack-neutral; the per-stack facts stay in the profiles.
  // Changed for git-required init (stack profiles removed): the profiles are deleted, so only the mk-plan part is checked.
  it('AC9: test setup check is neutral in mk-plan (config test command, test script, manifest dev dependencies)', async () => {
    const step = section(await read(MK_PLAN), 'Test setup');
    expect(step).toMatch(/`test` command in `\.maestrokit\/config\.yml`/);
    expect(step).toMatch(/test script/i);
    expect(step).toMatch(/manifest's dev dependencies/i);
  });

  it('AC9: structure item: plugin / Dart package keep the package layout (lib/, lib/src/, test/, example/), no template', async () => {
    const step = await planStructureItem();
    expect(step).toMatch(/plugin/i);
    expect(step).toMatch(/Dart package/i);
    for (const dir of ['lib/src/', 'example/']) expect(step, dir).toContain(dir);
    expect(step).toMatch(/no template/i);
  });

  it('AC9: new code goes under lib/src/', async () => {
    const step = await planStructureItem();
    expect(step).toMatch(/new code[^\n]*lib\/src\//i);
  });

  // version at base 0109e57: mk-plan 1.3.0
  it('AC9: mk-plan is bumped above 1.3.0', async () => {
    expect(greater(parts(version(await read(MK_PLAN))), parts('1.3.0'))).toBe(true);
  });

  it('AC9: npm run check:skills passes', async () => {
    const r = await execa(process.execPath, ['--import', 'tsx', 'scripts/check-skill-versions.ts'], { cwd: REPO_ROOT, reject: false, env: { NO_COLOR: '1', CI: '1' } });
    expect(r.exitCode, r.stderr || r.stdout).toBe(0);
  });
});
