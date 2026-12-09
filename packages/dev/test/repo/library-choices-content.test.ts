import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { commonChoices } from '../helpers/content.js';
import { REPO_ROOT } from '../helpers/temp.js';

const RN_CORE = 'tech/frameworks/react-native/rn-core/SKILL.md';
/** Common choices live in rn-core's references/common-choices.md (moved there from the skill). */
const RN_CORE_DIR = 'tech/frameworks/react-native/rn-core';
const MK_PLAN = 'shared/mk-plan/SKILL.md';
const MK_KNOWLEDGE = 'shared/mk-knowledge/SKILL.md';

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

/** Table rows (lines starting with `|`), without the header and separator lines. */
function tableRows(text: string): string[] {
  const rows = text.split('\n').filter((l) => l.trim().startsWith('|'));
  return rows.filter((l) => !/^\|[\s:|-]+\|?$/.test(l.trim())).slice(1);
}

const version = (text: string): string | undefined => /^version:\s*(\S+)\s*$/m.exec(text)?.[1];

describe('rn-core Common choices (BR1)', () => {
  it('AC1: has a Common choices table with forms, server data, global state, storage, secrets and navigation', async () => {
    const rows = tableRows(await commonChoices(RN_CORE_DIR)).map((r) => r.toLowerCase());
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const problem of [/form/, /server data|api/, /global.*state|client state/, /storage/, /secret/, /navigation/]) {
      expect(rows.some((r) => problem.test(r)), `row for ${String(problem)}`).toBe(true);
    }
  });

  it('AC1: the forms row recommends react-hook-form + zod', async () => {
    const rows = tableRows(await commonChoices(RN_CORE_DIR));
    const forms = rows.find((r) => /form/i.test(r));
    expect(forms).toBeDefined();
    expect(forms).toContain('react-hook-form');
    expect(forms).toContain('zod');
  });

  it('AC7: rn-core stays at 80 lines or fewer', async () => {
    const text = await read(RN_CORE);
    expect(text.replace(/\n$/, '').split('\n').length).toBeLessThanOrEqual(80);
  });
});

describe('mk-plan Library choices step (BR2, BR3, BR5, BR6)', () => {
  it('AC2: has a `## Library choices` section after the plan.md template (and before the Structure item, when mk-plan still has one)', async () => {
    const text = await read(MK_PLAN);
    const lib = text.indexOf('\n## Library choices');
    expect(lib).toBeGreaterThan(text.indexOf('\n## plan.md'));
    const structure = text.indexOf('\n## Structure item');
    if (structure !== -1) expect(lib).toBeLessThan(structure);
  });

  // Changed in stack-free core (AC7, BR6): "the project's manifest(s)" instead of package.json.
  it('AC2: checks the project manifest first and reuses an installed library without asking', async () => {
    const step = section(await read(MK_PLAN), 'Library choices');
    expect(step).toMatch(/project's manifest/i);
    expect(step).toMatch(/dependencies/);
    expect(step).toMatch(/reuse/i);
  });

  it('AC2: points to the stack skill `Common choices` and offers (a) library / (b) no dependency with a recommendation', async () => {
    const step = section(await read(MK_PLAN), 'Library choices');
    expect(step).toMatch(/Common choices|common-choices\.md/);
    expect(step).toContain('(a)');
    expect(step).toContain('(b)');
    expect(step).toMatch(/no dependency/i);
    expect(step).toMatch(/recommend/i);
    expect(step).toContain('gate ②');
  });

  it('AC2: names no library itself (stack-neutral)', async () => {
    const text = (await read(MK_PLAN)).toLowerCase();
    for (const lib of ['react-hook-form', 'zod', 'zustand', 'tanstack', 'react-query', 'mmkv', 'async-storage', 'securestore', 'expo-secure-store', 'react-navigation', 'expo-router', 'redux', 'formik', 'axios']) {
      expect(text, lib).not.toContain(lib);
    }
  });

  it('AC3: the gate ② line lists the library choice', async () => {
    const gate = (await read(MK_PLAN)).split('\n').find((l) => l.startsWith('Gate ②'));
    expect(gate).toBeDefined();
    expect(gate).toMatch(/library choice/i);
  });

  // The install command moved from mk-plan to `.maestrokit/stack.yaml` (`commands.install`); Expo keeps `npx expo install`.
  // Changed in stack-free core (AC7, BR5): the install command comes from config.yml `commands.install`; the Expo profile keeps its own.
  // Changed for git-required init (stack profiles removed): the RN profile is deleted; `npx expo install` stays in expo-core.
  it('AC5: the Library choices step installs only after gate ② with config.yml `commands.install` (expo-core keeps `npx expo install`)', async () => {
    const step = section(await read(MK_PLAN), 'Library choices');
    expect(step).toMatch(/after gate ②/);
    expect(step).toMatch(/`commands\.install` from `\.maestrokit\/config\.yml`/);
    expect(await read('tech/frameworks/react-native/expo/expo-core/SKILL.md')).toContain('npx expo install');
  });
});

describe('structure.md Libraries: (BR4)', () => {
  it('AC4: mk-plan writes the answer to structure.md `Libraries:` and reads it first so it is not asked again', async () => {
    const step = section(await read(MK_PLAN), 'Library choices');
    expect(step).toContain('structure.md');
    expect(step).toContain('Libraries:');
    expect(step).toMatch(/none \(declined\)/);
    expect(step).toMatch(/not asked again|never ask(ed)? again|no question/i);
  });

  it('AC4: mk-knowledge says structure.md holds `Libraries:`', async () => {
    const line = (await read(MK_KNOWLEDGE)).split('\n').find((l) => l.includes('`structure.md`') && l.includes('≤ 40 lines'));
    expect(line).toBeDefined();
    expect(line).toContain('Libraries:');
  });
});

describe('versions (BR7)', () => {
  it.each([
    [MK_PLAN, '1.2.0'],
    [RN_CORE, '1.1.0'],
    [MK_KNOWLEDGE, '1.3.0'],
  ])('AC6: %s is version >= %s', async (rel, min) => {
    // >= not ===: later flows bump these skills again (skill versions are bumped on every content change)
    const parts = (v: string | undefined): number[] => (v ?? '').split('.').map(Number);
    const [a, b] = [parts(version(await read(rel))), parts(min)];
    expect(a).toHaveLength(3);
    const cmp = a[0] !== b[0] ? a[0]! - b[0]! : a[1] !== b[1] ? a[1]! - b[1]! : a[2]! - b[2]!;
    expect(cmp, `version ${a.join('.')} < ${min}`).toBeGreaterThanOrEqual(0);
  });

  it('AC6: npm run check:skills passes', async () => {
    const r = await execa(process.execPath, ['--import', 'tsx', 'scripts/check-skill-versions.ts'], { cwd: REPO_ROOT, reject: false, env: { NO_COLOR: '1', CI: '1' } });
    expect(r.exitCode, r.stderr || r.stdout).toBe(0);
  });
});
