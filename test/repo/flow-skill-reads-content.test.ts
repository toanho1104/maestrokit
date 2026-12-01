import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/temp.js';

// Spec 2026-12-01-flutter-dogfood, §Amendment (BR6, BR7).
const MK_FEAT = 'commands/mk-feat.md';
const MK_FEAT_NOTEST = 'commands/mk-feat-notest.md';
const MK_RULES = 'shared/mk-rules/SKILL.md';

const read = async (rel: string): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');

const version = (text: string): string | undefined => /^version:\s*(\S+)\s*$/m.exec(text)?.[1];

describe('mk-feat reads each step skill (BR6)', () => {
  it('AC6: a line tells the main agent to read the step skill at `.claude/skills/<skill>/SKILL.md`', async () => {
    const lines = (await read(MK_FEAT)).split('\n');
    const line = lines.find((l) => /\.claude\/skills\/<[^>]+>\/SKILL\.md/.test(l));
    expect(line, 'no `.claude/skills/<skill>/SKILL.md` pattern').toBeDefined();
    expect(line).toMatch(/\bread/i);
  });

  it('AC6: the step skill is read once per flow, before its step', async () => {
    const text = await read(MK_FEAT);
    expect(text).toMatch(/once per flow/i);
    expect(text).toMatch(/before (each|every|the) step/i);
  });

  it('AC6: step 4 reads the stack `core_skills` from `.maestrokit/stack.yaml` when the task edits app code', async () => {
    const lines = (await read(MK_FEAT)).split('\n');
    const line = lines.find((l) => l.includes('core_skills'));
    expect(line, 'no line names core_skills').toBeDefined();
    expect(line).toMatch(/\bread/i);
    expect(line).toContain('.maestrokit/stack.yaml');
    expect(line).toMatch(/app code/i);
  });

  it('AC6: task skills stay on demand', async () => {
    const lines = (await read(MK_FEAT)).split('\n');
    expect(lines.some((l) => /task skill/i.test(l) && /on demand|only when/i.test(l))).toBe(true);
  });

  it('AC6: the old optional wording for stack skills (finding F1) is gone', async () => {
    const text = await read(MK_FEAT);
    expect(text).not.toContain('load the skills named in `.maestrokit/stack.yaml` only when the task touches that code');
  });

  it('AC6: mk-implement reads the stack core skills before the first task, except the testing skill', async () => {
    const text = await read('shared/mk-implement/SKILL.md');
    const line = text.split('\n').find((l) => l.includes('core_skills'));
    expect(line, 'no line names core_skills').toBeDefined();
    expect(line).toMatch(/\bread/i);
    expect(line).toContain('extra_core_skills');
    expect(line).toContain('.maestrokit/stack.yaml');
    expect(line).toMatch(/\.claude\/skills\/<[^>]+>\/SKILL\.md/);
    expect(line).toMatch(/except the testing skill/i);
    expect(line).toContain('rn-testing');
    expect(line).toContain('flutter-testing');
    const lines = text.split('\n');
    const before = lines.findIndex((l) => /^## Before the first task/.test(l));
    const perTask = lines.findIndex((l) => /^## Per task/.test(l));
    expect(before, 'no `## Before the first task` section').toBeGreaterThan(-1);
    expect(before).toBeLessThan(perTask);
  });

  it('AC6: mk-implement is version >= 1.4.0', async () => {
    const parts = (v: string | undefined): number[] => (v ?? '').split('.').map(Number);
    const [a, b] = [parts(version(await read('shared/mk-implement/SKILL.md'))), parts('1.4.0')];
    expect(a).toHaveLength(3);
    const cmp = a[0] !== b[0] ? a[0]! - b[0]! : a[1] !== b[1] ? a[1]! - b[1]! : a[2]! - b[2]!;
    expect(cmp, `version ${a.join('.')} < 1.4.0`).toBeGreaterThanOrEqual(0);
  });

  it('AC6: mk-feat-notest still loads no mk-test and no testing skill', async () => {
    const text = await read(MK_FEAT_NOTEST);
    const line = text.split('\n').find((l) => /do not (load|read)/i.test(l) && l.includes('mk-test'));
    expect(line, 'no "do not load mk-test" line').toBeDefined();
    expect(line).toContain('rn-testing');
    expect(line).toContain('flutter-testing');
  });
});

describe('mk-rules simple commands (BR7)', () => {
  it('AC7: mk-rules says shell commands are simple and literal: no shell variables, no `$(…)`', async () => {
    const lines = (await read(MK_RULES)).split('\n');
    const line = lines.find((l) => /simple/i.test(l) && /literal/i.test(l));
    expect(line, 'no simple + literal commands line').toBeDefined();
    expect(line).toMatch(/shell variables?/i);
    expect(line).toContain('$(');
    expect(line).toMatch(/allowlist/i);
  });

  it('AC7: mk-rules is version >= 1.3.0', async () => {
    // >= not ===: later flows bump skills again (D207)
    const parts = (v: string | undefined): number[] => (v ?? '').split('.').map(Number);
    const [a, b] = [parts(version(await read(MK_RULES))), parts('1.3.0')];
    expect(a).toHaveLength(3);
    const cmp = a[0] !== b[0] ? a[0]! - b[0]! : a[1] !== b[1] ? a[1]! - b[1]! : a[2]! - b[2]!;
    expect(cmp, `version ${a.join('.')} < 1.3.0`).toBeGreaterThanOrEqual(0);
  });

  it('AC7: npm run check:skills passes', async () => {
    const r = await execa(process.execPath, ['--import', 'tsx', 'scripts/check-skill-versions.ts'], { cwd: REPO_ROOT, reject: false, env: { NO_COLOR: '1', CI: '1' } });
    expect(r.exitCode, r.stderr || r.stdout).toBe(0);
  });
});
