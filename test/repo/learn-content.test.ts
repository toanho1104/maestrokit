// `/mk-learn` (product) and `/learn` (this repo) — build the knowledge tree up front.
// Content checks by file + keywords, never whole sentences.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasRepoFile, REPO_ROOT } from '../helpers/temp.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');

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

/** BR1: the role of each numbered step (`main · ` prefix as in the other flows, optional). */
const LEARN_ROLES: ReadonlyArray<[string, RegExp]> = [
  ['1', /^(main · )?Lead$/],
  ['2', /^(main · )?Knowledge keeper$/],
  ['3', /^(main · )?Knowledge keeper$/],
  ['4', /^(main · )?Lead$/],
];

/** Problems with steps 0–4 of a learn flow file (rows 1–4 in order with roles, step 0 Lead as a row or a `## 0 ·` section). */
function learnStepProblems(text: string): string[] {
  const problems: string[] = [];
  const rows = stepRows(text);
  const numbered = rows.filter((r) => /^\d+$/.test(r.step));
  const order = numbered.map((r) => r.step).filter((s) => s !== '0');
  if (order.join(',') !== '1,2,3,4') problems.push(`numbered steps ${order.join(',')}`);
  for (const [step, role] of LEARN_ROLES) {
    const row = numbered.find((r) => r.step === step);
    if (!row || !role.test(row.who)) problems.push(`step ${step} Who "${row?.who ?? '(missing)'}"`);
  }
  const zero = numbered.find((r) => r.step === '0');
  let zeroLead: boolean;
  if (zero) zeroLead = /^(main · )?Lead$/.test(zero.who);
  else {
    try {
      zeroLead = /\bLead\b/.test(section(text, '0'));
    } catch {
      zeroLead = false;
    }
  }
  if (!zeroLead) problems.push('step 0 is not Lead');
  return problems;
}

/** Problems with the single gate: one ◆ row by the developer between steps 1 and 2, naming modules and structure. */
function gateProblems(text: string): string[] {
  const rows = stepRows(text);
  const gates = rows.filter((r) => r.step.startsWith('◆'));
  if (gates.length !== 1) return [`${String(gates.length)} gates`];
  const gate = gates[0]!;
  const i = rows.indexOf(gate);
  const problems: string[] = [];
  if (rows[i - 1]?.step !== '1' || rows[i + 1]?.step !== '2') problems.push('gate is not between steps 1 and 2');
  if (gate.who !== 'developer') problems.push(`gate Who "${gate.who}"`);
  if (!/module/i.test(gate.line)) problems.push('gate does not name modules');
  if (!/structure/i.test(gate.line)) problems.push('gate does not name structure');
  return problems;
}

// Product files
const MK_LEARN = 'commands/mk-learn.md';
const MK_KNOWLEDGE = 'shared/mk-knowledge/SKILL.md';
const MK_CLARIFY = 'shared/mk-clarify/SKILL.md';
const MK_DEBUG = 'shared/mk-debug/SKILL.md';
const STRUCTURE_FIRST = 'shared/mk-plan/references/structure-first.md';

// Internal copies (private repo only)
const LEARN = '.claude/commands/learn.md';
const KNOWLEDGE = '.claude/skills/knowledge/SKILL.md';
const CLARIFY = '.claude/skills/clarify/SKILL.md';
const DEBUG = '.claude/skills/debug/SKILL.md';
const DEV_README = 'docs/dev/README.md';
const PRIVATE = hasRepoFile('.claude/skills');

describe('/mk-learn steps and roles (BR1)', () => {
  it('AC1: mk-learn.md has steps 0–4 with roles Lead / Knowledge keeper', async () => {
    expect(learnStepProblems(await read(MK_LEARN))).toEqual([]);
  });

  it('AC1: one gate, by the developer, after step 1: modules + structure', async () => {
    expect(gateProblems(await read(MK_LEARN))).toEqual([]);
  });

  it('AC1: no tester step, and a line saying no code or test changes', async () => {
    const text = await read(MK_LEARN);
    expect(stepRows(text).filter((r) => /tester/i.test(r.who)).map((r) => r.line)).toEqual([]);
    expect(lineWith(text, NEG, /tester/i), 'no "no tester" line').toBeDefined();
    expect(lineWith(text, NEG, /\bcode\b/i, /\btests?\b/i), 'no "no code or test changes" line').toBeDefined();
  });
});

describe('/mk-learn resume (BR2)', () => {
  it('AC2: names the spec folder `.maestrokit/specs/<date>-learn/`', async () => {
    expect(await read(MK_LEARN)).toMatch(/\.maestrokit\/specs\/<[^>]+>-learn\//);
  });

  it('AC2: each module is marked `done` before the next; the next run continues with the modules not done', async () => {
    const text = await read(MK_LEARN);
    expect(lineWith(text, /module/i, /\bdone\b/), 'no per-module done line').toBeDefined();
    expect(lineWith(text, /continue|resume/i, /module/i, /not `?done`?/i), 'no "continue with modules not done" line').toBeDefined();
  });

  it('AC2: a module with a note that is not stale is skipped ("already known")', async () => {
    const text = await read(MK_LEARN);
    expect(lineWith(text, /stale/i, /skip/i), 'no skip-unless-stale line').toBeDefined();
    expect(text).toMatch(/already known/i);
  });

  it('AC2: the status.md template is a /mk-learn one with a `Next:` line', async () => {
    const t = statusTemplate(await read(MK_LEARN));
    expect(lines(t)[0]).toMatch(/· \/mk-learn$/);
    expect(t).toMatch(/^Next: /m);
  });
});

describe('/mk-learn limits (BR5)', () => {
  it('AC5: reads only entry files and exports of a module', async () => {
    expect(lineWith(await read(MK_LEARN), /entry/i, /exports?/i)).toBeDefined();
  });

  it('AC5: a module with more than ~40 files → split proposal', async () => {
    expect(lineWith(await read(MK_LEARN), /\b40\b/, /split/i)).toBeDefined();
  });

  it('AC5: reads mk-knowledge §Learn, and structure-first.md when structure.md is missing', async () => {
    const text = await read(MK_LEARN);
    expect(text).toContain('mk-knowledge');
    expect(lineWith(text, /structure-first\.md/, /structure\.md/), 'no structure-first line').toBeDefined();
    expect(hasRepoFile(STRUCTURE_FIRST)).toBe(true);
  });
});

describe('inferred rules (BR3)', () => {
  it('AC3: mk-knowledge ≥ 1.7.0 shows `(inferred)` on a business rule in the note format', async () => {
    const text = await read(MK_KNOWLEDGE);
    expect(atLeast(version(text), '1.7.0'), `mk-knowledge ${String(version(text))}`).toBe(true);
    expect(lineWith(text, /BR(\d|<n>)/, /\(inferred\)/), 'no BR … (inferred) example').toBeDefined();
  });

  it('AC3: mk-knowledge drops `(inferred)` when a gate confirms the rule', async () => {
    expect(lineWith(await read(MK_KNOWLEDGE), /\(inferred\)/, /drop|remove/i, /gate|confirm/i)).toBeDefined();
  });

  it('AC3: mk-clarify ≥ 1.2.0 and mk-debug ≥ 1.1.0 treat `(inferred)` rules as unconfirmed and ask', async () => {
    const problems: string[] = [];
    for (const [rel, min] of [[MK_CLARIFY, '1.2.0'], [MK_DEBUG, '1.1.0']] as const) {
      const text = await read(rel);
      if (!atLeast(version(text), min)) problems.push(`${rel} version ${String(version(text))}`);
      if (!lineWith(text, /\(inferred\)/, /unconfirmed|not confirmed/i, /\bask/i)) problems.push(`${rel}: no inferred → unconfirmed, ask line`);
    }
    expect(problems).toEqual([]);
  });
});

describe('Shared list and Learn method (BR4)', () => {
  it('AC4: mk-knowledge has the `## Shared` rule (≤ 10 lines, from `map --top`) and a `## Learn` section', async () => {
    const text = await read(MK_KNOWLEDGE);
    expect(lineWith(text, /## Shared/, /\b10\b/) ?? lineWith(text, /Shared/, /\b10\b/), 'no Shared ≤ 10 rule').toBeDefined();
    expect(text).toMatch(/map --top/);
    const learn = section(text, 'Learn');
    expect(learn).toMatch(/entry/i);
    expect(learn).toMatch(/`?where`?/);
  });
});

describe('shipped docs (BR7)', () => {
  it('AC7: README lists `/mk-learn` in the features and the installed commands, and does not document `map --top`', async () => {
    const text = await read('README.md');
    expect(section(text, 'What it does')).toMatch(/`\/mk-learn\b/);
    expect(lineWith(text, /\.claude\/commands\//, /mk-learn\.md/), 'What gets installed').toBeDefined();
    expect(text).not.toMatch(/--top\b/);
  });

  // docs/ is not in the public copy
  it.skipIf(!hasRepoFile('docs/overview.md'))('AC7: overview names mk-learn in its table and has a `## 3c. /mk-learn` section', async () => {
    const text = await read('docs/overview.md');
    expect(lineWith(text, /^\|/, /mk-learn/), 'no table row for mk-learn').toBeDefined();
    expect(text).toMatch(/^## 3c\. `?\/mk-learn/m);
  });

  it('AC7: a minor changeset names /mk-learn (pending, or released into .changeset/pre/)', async () => {
    const files: string[] = [];
    for (const sub of ['.changeset', '.changeset/pre']) {
      if (!hasRepoFile(sub)) continue;
      const names = await readdir(path.join(REPO_ROOT, ...sub.split('/')));
      files.push(...names.filter((f) => f.endsWith('.md')).map((f) => `${sub}/${f}`));
    }
    const texts = await Promise.all(files.map((f) => read(f)));
    const hit = texts.find((t) => t.includes('/mk-learn'));
    expect(hit, 'no changeset names /mk-learn').toBeDefined();
    expect(hit).toMatch(/^['"]maestrokit['"]:\s*minor\s*$/m);
  });
});

describe.skipIf(!PRIVATE)('internal /learn mirrors the product (BR8)', () => {
  it('AC8: learn.md has the same steps, roles and gate, uses docs/dev/specs/<date>-learn/ and the internal map', async () => {
    const text = await read(LEARN);
    expect([...learnStepProblems(text), ...gateProblems(text)]).toEqual([]);
    expect(text).toMatch(/docs\/dev\/specs\/<[^>]+>-learn\//);
    expect(text).toContain('docs/dev/knowledge/');
    expect(text).toContain('map --top 20 --knowledge docs/dev/knowledge');
    expect(text).not.toMatch(/\.maestrokit\/specs\//);
  });

  it('AC8: internal knowledge, clarify and debug carry the inferred / Shared / Learn rules', async () => {
    const problems: string[] = [];
    const know = await read(KNOWLEDGE);
    if (!lineWith(know, /BR(\d|<n>)/, /\(inferred\)/)) problems.push('knowledge: no BR … (inferred)');
    if (!lineWith(know, /\(inferred\)/, /drop|remove/i, /gate|confirm/i)) problems.push('knowledge: no drop-on-confirm');
    if (!lineWith(know, /Shared/, /\b10\b/)) problems.push('knowledge: no Shared ≤ 10 rule');
    if (!/^## Learn/m.test(know)) problems.push('knowledge: no ## Learn');
    for (const rel of [CLARIFY, DEBUG]) {
      if (!lineWith(await read(rel), /\(inferred\)/, /unconfirmed|not confirmed/i, /\bask/i)) problems.push(`${rel}: no inferred line`);
    }
    expect(problems).toEqual([]);
  });

  it('AC8: docs/dev/README lists /learn with its file', async () => {
    expect(lineWith(await read(DEV_README), /^\|/, /`\/learn`/, /\.claude\/commands\/learn\.md/)).toBeDefined();
  });
});
