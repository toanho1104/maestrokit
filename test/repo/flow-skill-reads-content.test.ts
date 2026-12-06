import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/temp.js';

// Flutter dogfood, §Amendment (BR6, BR7).
const MK_FEAT = 'commands/mk-feat.md';
const MK_FEAT_NOTEST = 'commands/mk-feat-notest.md';
const MK_RULES = 'rules/mk-rules.md'; // moved from shared/mk-rules/SKILL.md (install rules BR1)

const read = async (rel: string): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');

const version = (text: string): string | undefined => /^version:\s*(\S+)\s*$/m.exec(text)?.[1];

describe('mk-feat reads each step skill (BR6)', () => {
  // Changed for step skills out (BR3): step skills are read from `.maestrokit/steps/<skill>/SKILL.md`.
  it('AC6: a line tells the main agent to read the step skill at `.maestrokit/steps/<skill>/SKILL.md`', async () => {
    const lines = (await read(MK_FEAT)).split('\n');
    const line = lines.find((l) => /\.maestrokit\/steps\/<[^>]+>\/SKILL\.md/.test(l));
    expect(line, 'no `.maestrokit/steps/<skill>/SKILL.md` pattern').toBeDefined();
    expect(line).toMatch(/\bread/i);
  });

  // Changed by install rules (BR7): "once per flow" → before the step, in every new session and after a compaction.
  it('AC6: the step skill is read before its step, in every new session and after a compaction', async () => {
    const text = await read(MK_FEAT);
    expect(text).not.toMatch(/once per flow/i);
    expect(text).toMatch(/before (each|every|the) step/i);
    expect(text).toMatch(/new session/i);
    expect(text).toMatch(/compaction/i);
  });

  // Changed in stack-free core (AC7, BR6): stack skills are the installed skills not prefixed `mk-`, not stack.yaml `core_skills`.
  it('AC6: step 4 reads the core stack skills (installed, not prefixed `mk-`) when the task edits app code', async () => {
    const lines = (await read(MK_FEAT)).split('\n');
    const line = lines.find((l) => /stack skills/i.test(l) && /app code/i.test(l));
    expect(line, 'no stack-skills line').toBeDefined();
    expect(line).toMatch(/\bread/i);
    expect(line).toMatch(/not prefixed `mk-`/);
    expect(line).toMatch(/core/i);
    expect(line).toContain('*-testing');
  });

  it('AC6: task skills stay on demand', async () => {
    const lines = (await read(MK_FEAT)).split('\n');
    expect(lines.some((l) => /task skill/i.test(l) && /on demand|only when/i.test(l))).toBe(true);
  });

  it('AC6: the old optional wording for stack skills (finding F1) is gone', async () => {
    const text = await read(MK_FEAT);
    expect(text).not.toContain('load the skills named in `.maestrokit/stack.yaml` only when the task touches that code');
  });

  // Changed in stack-free core (AC7, BR6): core skills = installed non-`mk-` `*-core` skills; the testing skill `*-testing` is the tester's.
  it('AC6: mk-implement reads the stack core skills before the first task, except the testing skill', async () => {
    const text = await read('shared/mk-implement/SKILL.md');
    const line = text.split('\n').find((l) => l.includes('-core'));
    expect(line, 'no line names the core skills').toBeDefined();
    expect(line).toMatch(/\bread/i);
    expect(line).toMatch(/not prefixed `mk-`/);
    // Changed for step skills out (BR3): a step file is the same text for both agents, so the stack-skill folder is named for each.
    expect(line).toContain('`.claude/skills/`');
    expect(line).toContain('`.agents/skills/`');
    expect(line).toMatch(/(not|except) the testing skill/i);
    expect(line).toContain('*-testing');
    expect(line).toMatch(/tester/i);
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
    expect(line).toContain('*-testing'); // stack-free core (AC7): the testing skill named by pattern, not per stack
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
  // install rules: 'mk-rules is version >= 1.3.0' dropped — the rule file (rules/mk-rules.md) carries no version.

  it('AC7: npm run check:skills passes', async () => {
    const r = await execa(process.execPath, ['--import', 'tsx', 'scripts/check-skill-versions.ts'], { cwd: REPO_ROOT, reject: false, env: { NO_COLOR: '1', CI: '1' } });
    expect(r.exitCode, r.stderr || r.stdout).toBe(0);
  });
});
