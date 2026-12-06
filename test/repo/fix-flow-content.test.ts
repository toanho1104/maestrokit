// fix flow: `/mk-fix` + `/mk-fix-notest` (product) and `/fix` + `/fix-notest` (this repo), role names in every flow.
// Content checks by file + keywords, never whole sentences.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasRepoFile, REPO_ROOT } from '../helpers/temp.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');
const size = async (rel: string): Promise<number> => (await stat(path.join(REPO_ROOT, ...rel.split('/')))).size;

const lines = (text: string): string[] => text.split('\n');
const lineWith = (text: string, ...res: RegExp[]): string | undefined => lines(text).find((l) => res.every((re) => re.test(l)));

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const all = lines(text);
  const start = all.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = all.findIndex((l, i) => i > start && l.startsWith('## '));
  return all.slice(start, end === -1 ? undefined : end).join('\n');
}

/** The status.md template block (fenced) of a flow command. */
function statusTemplate(text: string): string {
  const m = /## status\.md template\n```\n([\s\S]*?)\n```/.exec(text);
  if (!m) throw new Error('no status.md template block');
  return m[1] ?? '';
}

interface StepRow {
  readonly step: string;
  readonly who: string;
  readonly line: string;
}
/** Rows of the `| # | Who | … |` steps table (header and separator left out). */
function stepRows(text: string): StepRow[] {
  const all = lines(text);
  const head = all.findIndex((l) => /^\|\s*#\s*\|\s*Who\s*\|/.test(l));
  if (head === -1) throw new Error('no `| # | Who |` steps table');
  const rows: StepRow[] = [];
  for (const l of all.slice(head + 2)) {
    if (!l.startsWith('|')) break;
    const cells = l.split('|').slice(1, -1).map((c) => c.trim());
    rows.push({ step: cells[0] ?? '', who: (cells[1] ?? '').replace(/\*\*/g, ''), line: l });
  }
  return rows;
}
const NEG = /\b(no|never|not|don't|do not|nor|without)\b/i;
const version = (text: string): string | undefined => /^version:\s*(\S+)\s*$/m.exec(text)?.[1];
const atLeast = (v: string | undefined, min: string): boolean => {
  const a = (v ?? '').split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? NaN) !== (b[i] ?? 0)) return (a[i] ?? -1) > (b[i] ?? 0);
  }
  return true;
};

// Product files
const MK_FIX = 'commands/mk-fix.md';
const MK_FIX_NOTEST = 'commands/mk-fix-notest.md';
const MK_FEAT = 'commands/mk-feat.md';
const MK_FEAT_NOTEST = 'commands/mk-feat-notest.md';
const MK_DEBUG = 'shared/mk-debug/SKILL.md';
const MK_TEST = 'agents/tester/skills/mk-test/SKILL.md';
const MK_TESTER = 'agents/tester/mk-tester.md';
const MK_IMPLEMENT = 'shared/mk-implement/SKILL.md';
const MK_KNOWLEDGE = 'shared/mk-knowledge/SKILL.md';

// Internal copies (private repo only)
const FIX = '.claude/commands/fix.md';
const FIX_NOTEST = '.claude/commands/fix-notest.md';
const FEAT = '.claude/commands/feat.md';
const FEAT_NOTEST = '.claude/commands/feat-notest.md';
const DEBUG = 'docs/dev/steps/debug/SKILL.md';
const TEST = 'docs/dev/steps/test/SKILL.md';
const TESTER = '.claude/agents/tester.md';
const DEV_README = 'docs/dev/README.md';
const PRIVATE = hasRepoFile('.claude/skills');

const ROLES = ['Lead', 'Analyst', 'Architect', 'Debugger', 'Developer', 'Knowledge keeper'];
const MAIN_ROLE = new RegExp(`^main · (${ROLES.join('|')})$`);
/** BR1: the role of each `/mk-fix` step. */
const FIX_ROLES: ReadonlyArray<[string, RegExp]> = [
  ['1', /^main · Analyst$/],
  ['2', /· Tester$/],
  ['3', /^main · Debugger$/],
  ['4', /^main · Developer$/],
  ['5', /· Tester$/],
  ['6', /^main · Knowledge keeper$/],
  ['7', /^main · Lead$/],
];

/** Problems with the steps 0–7 of a fix flow file (rows 1–7 in order with roles, step 0 Lead). */
function fixStepProblems(text: string): string[] {
  const problems: string[] = [];
  const rows = stepRows(text);
  const numbered = rows.filter((r) => /^\d+$/.test(r.step));
  const order = numbered.map((r) => r.step).filter((s) => s !== '0');
  if (order.join(',') !== '1,2,3,4,5,6,7') problems.push(`numbered steps ${order.join(',')}`);
  for (const [step, role] of FIX_ROLES) {
    const row = numbered.find((r) => r.step === step);
    if (!row || !role.test(row.who)) problems.push(`step ${step} Who "${row?.who ?? '(missing)'}"`);
  }
  const zero = numbered.find((r) => r.step === '0');
  let zeroLead: boolean;
  if (zero) zeroLead = /^main · Lead$/.test(zero.who);
  else {
    // step 0 kept as its own `## 0 · …` section (as in mk-feat.md): it must name the Lead
    try {
      zeroLead = /\bLead\b/.test(section(text, '0'));
    } catch {
      zeroLead = false;
    }
  }
  if (!zeroLead) problems.push('step 0 is not Lead');
  return problems;
}

/** Problems with the Who column of a full flow file: every cell `main · <Role>`, `<tester> · Tester`, `developer` or `—`. */
function whoProblems(text: string, tester: string): string[] {
  const rows = stepRows(text);
  const bad = rows
    .filter((r) => !(MAIN_ROLE.test(r.who) || r.who === `${tester} · Tester` || r.who === 'developer'))
    .map((r) => `"${r.who}" in ${r.line}`);
  if (!rows.some((r) => r.who === `${tester} · Tester`)) bad.push(`no \`${tester} · Tester\` row`);
  return bad;
}

describe('/mk-fix steps and roles (BR1)', () => {
  it('AC1: mk-fix.md has steps 0–7 in order with the BR1 roles', async () => {
    expect(fixStepProblems(await read(MK_FIX))).toEqual([]);
  });

  it('AC1: one gate only, right after step 3, where the developer approves cause + fix', async () => {
    const rows = stepRows(await read(MK_FIX));
    const gates = rows.filter((r) => r.step.startsWith('◆'));
    expect(gates).toHaveLength(1);
    const i = rows.indexOf(gates[0]!);
    expect(rows[i - 1]?.step).toBe('3');
    expect(rows[i + 1]?.step).toBe('4');
    expect(gates[0]!.who).toBe('developer');
    expect(gates[0]!.line).toMatch(/cause/i);
    expect(gates[0]!.line).toMatch(/fix/i);
  });

  it('AC1: a fresh mk-tester is started for step 2 and for step 5', async () => {
    const line = lineWith(await read(MK_FIX), /fresh/i, /mk-tester/, /\b2\b/, /\b5\b/);
    expect(line, 'no line starts a fresh mk-tester for steps 2 and 5').toBeDefined();
  });

  it('AC1: at most 7 test cases per AC', async () => {
    expect(lineWith(await read(MK_FIX), /\b7\b/, /per AC/i)).toBeDefined();
  });

  it('AC1: FAIL → fix → step 5 again, max 2 rounds', async () => {
    const line = lineWith(await read(MK_FIX), /\b2 rounds\b/i);
    expect(line).toBeDefined();
    expect(line).toMatch(/FAIL/);
  });

  it('AC1: mk-fix.md is no larger than mk-feat.md (loaded whole every run)', async () => {
    expect(await size(MK_FIX)).toBeLessThanOrEqual(await size(MK_FEAT));
  });

  it('AC1: mk-implement and mk-knowledge name /mk-fix (tasks from bug.md, notes only when behavior changed), minor bump', async () => {
    const impl = await read(MK_IMPLEMENT);
    const know = await read(MK_KNOWLEDGE);
    expect(lineWith(impl, /\/mk-fix\b/, /bug\.md/), 'mk-implement: no /mk-fix + bug.md line').toBeDefined();
    expect(lineWith(know, /\/mk-fix\b/, /behavio(u)?r|business rule/i), 'mk-knowledge: no /mk-fix line').toBeDefined();
    expect(atLeast(version(impl), '1.6.0'), `mk-implement ${String(version(impl))}`).toBe(true);
    expect(atLeast(version(know), '1.6.0'), `mk-knowledge ${String(version(know))}`).toBe(true);
  });
});

describe('/mk-fix spec folder and bug.md (BR2)', () => {
  it('AC2: mk-fix.md names the spec folder `.maestrokit/specs/<date>-fix-<slug>/`', async () => {
    expect(await read(MK_FIX)).toMatch(/\.maestrokit\/specs\/<[^>]+>-fix-<slug>\//);
  });

  it('AC2: mk-fix.md names `bug.md` (≤ 60 lines) with symptom, expected / actual and ACs', async () => {
    const text = await read(MK_FIX);
    expect(lineWith(text, /bug\.md/, /60 lines/)).toBeDefined();
    expect(text).toMatch(/symptom/i);
    expect(text).toMatch(/expected/i);
    expect(text).toMatch(/actual/i);
    expect(text).toMatch(/\bACs?\b|acceptance criteria/i);
  });

  it('AC2: the status.md template is a /mk-fix one with a `Next:` line and Knowledge notes', async () => {
    const t = statusTemplate(await read(MK_FIX));
    expect(lines(t)[0]).toMatch(/· \/mk-fix$/);
    expect(t).toMatch(/^Next: /m);
    expect(t).toContain('## Knowledge notes');
    expect(t).toMatch(/round 1\/2/);
  });

  it('AC2: statuses are the same as /mk-feat', async () => {
    const statuses = (text: string): string | undefined => lineWith(text, /^Statuses:/);
    expect(statuses(await read(MK_FIX))).toBe(statuses(await read(MK_FEAT)));
  });

  it('AC2: mk-debug ≥ 1.0.0 holds the bug.md format (sections, `## Cause`, `## Fix`)', async () => {
    const text = await read(MK_DEBUG);
    expect(/^name:\s*mk-debug\s*$/m.test(text)).toBe(true);
    expect(atLeast(version(text), '1.0.0'), `mk-debug ${String(version(text))}`).toBe(true);
    for (const re of [/symptom/i, /steps to reproduce/i, /expected/i, /actual/i, /related rules?/i, /acceptance criteria|\bAC1\b/i, /manual check/i, /## Cause/, /## Fix/, /60 lines/]) {
      expect(text, String(re)).toMatch(re);
    }
  });
});

describe('/mk-fix untestable bug (BR3)', () => {
  it.each([[MK_FIX], [MK_TEST]])('AC3: %s names `NOT-REPRODUCIBLE-BY-TEST` and forbids a fake test', async (rel) => {
    const text = await read(rel);
    expect(text).toContain('NOT-REPRODUCIBLE-BY-TEST');
    expect(lines(text).some((l) => /fake test/i.test(l) && NEG.test(l)), 'no "no fake test" line').toBe(true);
  });

  it('AC3: mk-fix.md has the Analyst add manual check steps that the gate shows', async () => {
    const text = await read(MK_FIX);
    expect(lineWith(text, /NOT-REPRODUCIBLE-BY-TEST/, /manual/i) ?? lineWith(text, /manual (check )?steps/i, /bug\.md/)).toBeDefined();
    expect(lineWith(text, /manual/i, /gate/i), 'gate does not show the manual steps').toBeDefined();
  });

  it('AC3: mk-fix.md report line 1 is `⚠ NOT VERIFIED: manual check — <steps>`', async () => {
    expect(await read(MK_FIX)).toMatch(/⚠ NOT VERIFIED: manual check — <steps>/);
  });
});

describe('/mk-fix not a bug or too big (BR4)', () => {
  // Changed for request routing (BR1): step 1 now also routes new behavior to /mk-feat, so the line is the Debugger's.
  it('AC4: mk-fix.md tells the Debugger to recommend /mk-feat for new behavior or a big change', async () => {
    const line = lineWith(await read(MK_FIX), /\/mk-feat\b/, /new behavio(u)?r/i, /Debugger/);
    expect(line, 'no line recommends /mk-feat for new behavior').toBeDefined();
    expect(line).toMatch(/Debugger/);
    expect(line).toMatch(/bigger|big|new module|new dependenc|> ?~?5 files/i);
  });

  it('AC4: mk-fix.md leaves the choice to the developer', async () => {
    const line = lineWith(await read(MK_FIX), /\/mk-feat\b/, /new behavio(u)?r/i, /Debugger/);
    expect(line).toMatch(/developer decides|developer chooses|ask the developer/i);
  });

  // Changed for request routing (BR1): step 1 also names /mk-feat now; look in step 3 only.
  it('AC4: mk-debug says the same at step 3', async () => {
    expect(lineWith(section(await read(MK_DEBUG), 'Step 3'), /\/mk-feat\b/, /new behavio(u)?r|bigger|new module|new dependenc/i)).toBeDefined();
  });
});

describe('/mk-fix-notest (BR5)', () => {
  it('AC5: runs `mk-fix.md` exactly, with changes', async () => {
    expect(lineWith(await read(MK_FIX_NOTEST), /\.claude\/commands\/mk-fix\.md`? exactly/)).toBeDefined();
  });

  it('AC5: steps 2 and 5 are `skipped`', async () => {
    expect(await read(MK_FIX_NOTEST)).toMatch(/steps? 2 and 5[^\n]*`skipped`/i);
  });

  it('AC5: never writes or proposes tests', async () => {
    const text = await read(MK_FIX_NOTEST);
    expect(lines(text).some((l) => /\b(propose|suggest)/i.test(l) && /tests?\b/i.test(l) && NEG.test(l))).toBe(true);
  });

  it('AC5: the gate stays', async () => {
    expect(lineWith(await read(MK_FIX_NOTEST), /gate/i, /\b(stays|kept|keeps?|still)\b/i)).toBeDefined();
  });

  it('AC5: step 4 ends with the full `npx maestrokit verify`', async () => {
    expect(lineWith(await read(MK_FIX_NOTEST), /step 4/i, /`npx maestrokit verify`/)).toBeDefined();
  });

  it('AC5: the report starts with `⚠ NO NEW TESTS (/mk-fix-notest)`', async () => {
    const report = section(await read(MK_FIX_NOTEST), 'Report');
    const items = lines(report).filter((l) => /^\d+\. /.test(l));
    expect(items[0]).toContain('⚠ NO NEW TESTS (/mk-fix-notest)');
  });

  it('AC5: the report lists manual check steps', async () => {
    const report = section(await read(MK_FIX_NOTEST), 'Report');
    const line = lineWith(report, /manual/i);
    expect(line).toBeDefined();
    expect(NEG.test(line!)).toBe(false);
  });
});

describe('role names in every flow (BR6)', () => {
  const full: Array<[string, string]> = [
    [MK_FEAT, 'mk-tester'],
    [MK_FIX, 'mk-tester'],
    ...(PRIVATE ? ([[FEAT, 'tester'], [FIX, 'tester']] as Array<[string, string]>) : []),
  ];

  it.each(full)('AC6: %s Who column shows `main · <Role>`, `%s · Tester` or `developer`', async (rel, tester) => {
    expect(whoProblems(await read(rel), tester)).toEqual([]);
  });

  it('AC6: mk-feat.md roles per step (1 Analyst, 2 Architect, 3/5 Tester, 4 Developer, 6 Knowledge keeper, 7 Lead)', async () => {
    const rows = stepRows(await read(MK_FEAT));
    const who = (step: string): string | undefined => rows.find((r) => r.step === step)?.who;
    expect([who('1'), who('2'), who('3'), who('4'), who('5'), who('6'), who('7')]).toEqual([
      'main · Analyst', 'main · Architect', 'mk-tester · Tester', 'main · Developer', 'mk-tester · Tester', 'main · Knowledge keeper', 'main · Lead',
    ]);
  });

  it('AC6: the notest flows name the main role (`main · <Role>`)', async () => {
    const files = [MK_FEAT_NOTEST, MK_FIX_NOTEST, ...(PRIVATE ? [FEAT_NOTEST, FIX_NOTEST] : [])];
    const missing: string[] = [];
    for (const rel of files) {
      const text = await read(rel).catch(() => '');
      if (!new RegExp(`main · (${ROLES.join('|')})`).test(text)) missing.push(rel);
    }
    expect(missing).toEqual([]);
  });

  it('AC6: every full flow says gate and report messages start with the role name', async () => {
    const missing: string[] = [];
    for (const [rel] of full) {
      const text = await read(rel).catch(() => '');
      const line = lineWith(text, /(start|begin)s? with the role/i);
      if (!line || !/(gate|report)/i.test(line) || !new RegExp(`(${ROLES.join('|')}) — `).test(line)) missing.push(rel);
    }
    expect(missing).toEqual([]);
  });
});

describe('shipped docs and tester for the fix flow (BR7)', () => {
  it('AC7: README lists /mk-fix and /mk-fix-notest and has a "How a `/mk-fix` flow runs" table with roles', async () => {
    const text = await read('README.md');
    expect(text).toMatch(/`\/mk-fix <[^>]+>`/);
    expect(text).toMatch(/`\/mk-fix-notest <[^>]+>`/);
    const how = section(text, 'How a `/mk-fix` flow runs');
    for (const role of ['Lead', 'Analyst', 'Tester', 'Debugger', 'Developer', 'Knowledge keeper']) expect(how, role).toContain(role);
    expect(lineWith(text, /\.claude\/commands\//, /mk-fix\.md/, /mk-fix-notest\.md/), 'What gets installed').toBeDefined();
  });

  // docs/ is not in the public copy
  it.skipIf(!hasRepoFile('docs/overview.md'))('AC7: overview names /mk-fix and /mk-fix-notest in its table and has a `/mk-fix` section', async () => {
    const text = await read('docs/overview.md');
    expect(lineWith(text, /^\|/, /mk-fix\.md/, /mk-fix-notest/), 'no table row for the fix commands').toBeDefined();
    expect(text).toMatch(/^## [^\n]*`\/mk-fix /m);
  });

  it('AC7: mk-test ≥ 1.5.0 has a Fix flow section (reproduce at step 2, check at step 5)', async () => {
    const text = await read(MK_TEST);
    expect(atLeast(version(text), '1.5.0'), `mk-test ${String(version(text))}`).toBe(true);
    const fix = section(text, 'Fix flow');
    expect(fix).toContain('bug.md');
    expect(fix).toMatch(/step 2/i);
    expect(fix).toMatch(/step 5/i);
    expect(fix).toMatch(/\b7\b[^\n]*per AC/i);
  });

  it('AC7: mk-tester names /mk-fix steps 2 and 5 and reads bug.md', async () => {
    const text = await read(MK_TESTER);
    expect(lineWith(text, /\/mk-fix\b/, /\b2\b/, /\b5\b/)).toBeDefined();
    expect(text).toContain('bug.md');
  });
});

describe.skipIf(!PRIVATE)('internal /fix mirrors the product (BR8)', () => {
  it('AC8: fix.md uses `docs/dev/specs/<date>-fix-<slug>/` and the internal verify', async () => {
    const text = await read(FIX);
    expect(text).toMatch(/docs\/dev\/specs\/<[^>]+>-fix-<slug>\//);
    expect(text).toContain('npm run build && node dist/cli.js verify');
    expect(text).not.toContain('npx maestrokit verify');
  });

  it('AC8: fix.md has the same steps, roles, one gate and untestable rule as mk-fix.md', async () => {
    const text = await read(FIX);
    expect(fixStepProblems(text)).toEqual([]);
    expect(stepRows(text).filter((r) => r.step.startsWith('◆'))).toHaveLength(1);
    expect(text).toContain('NOT-REPRODUCIBLE-BY-TEST');
  });

  it('AC8: fix-notest.md runs fix.md with steps 2 and 5 skipped and reports `⚠ NO NEW TESTS (/fix-notest)`', async () => {
    const text = await read(FIX_NOTEST);
    expect(text).toMatch(/\.claude\/commands\/fix\.md`? exactly/);
    expect(text).toMatch(/steps? 2 and 5[^\n]*`skipped`/i);
    expect(text).toContain('⚠ NO NEW TESTS (/fix-notest)');
  });

  it('AC8: the internal debug skill is hidden from the model and the user menu', async () => {
    const text = await read(DEBUG);
    expect(text).toMatch(/^disable-model-invocation:\s*true\s*$/m);
    expect(text).toMatch(/^user-invocable:\s*false\s*$/m);
    expect(text).toMatch(/## Cause/);
  });

  it('AC8: the internal test skill has the Fix flow section', async () => {
    const fix = section(await read(TEST), 'Fix flow');
    expect(fix).toContain('bug.md');
    expect(fix).toContain('NOT-REPRODUCIBLE-BY-TEST');
  });

  it('AC8: the internal tester agent names /fix steps 2 and 5 and bug.md', async () => {
    const text = await read(TESTER);
    expect(lineWith(text, /\/fix\b/, /\b2\b/, /\b5\b/)).toBeDefined();
    expect(text).toContain('bug.md');
  });

  it('AC8: docs/dev/README.md lists /fix and /fix-notest', async () => {
    const text = await read(DEV_README);
    expect(text).toMatch(/`\/fix <[^>]+>`/);
    expect(text).toMatch(/`\/fix-notest <[^>]+>`/);
  });
});
