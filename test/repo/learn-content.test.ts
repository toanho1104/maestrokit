// `/mk-learn-shallow` + `/mk-learn-deep` (product) and `/learn-shallow` + `/learn-deep` (this repo) — build the knowledge tree up front.
// Moved from the single `/mk-learn` (code-map-md spec): each old check now targets the file that holds that step.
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

interface StepRow {
  readonly step: string;
  readonly who: string;
  readonly line: string;
}
/** Rows of the `| # | Who | … |` steps table (header and separator left out). */
function stepRows(text: string): StepRow[] {
  const all = lines(text);
  const head = all.findIndex((l) => /^\|\s*#\s*\|\s*Who\s*\|/.test(l));
  if (head === -1) return [];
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

// Product files (`/mk-learn` was split into `/mk-learn-shallow` and `/mk-learn-deep`; the old checks follow the step that moved)
const SHALLOW = 'commands/mk-learn-shallow.md';
const DEEP = 'commands/mk-learn-deep.md';
const MK_KNOWLEDGE = 'shared/mk-knowledge/SKILL.md';
const MK_CLARIFY = 'shared/mk-clarify/SKILL.md';
const MK_DEBUG = 'shared/mk-debug/SKILL.md';
const STRUCTURE_FIRST = 'shared/mk-plan/references/structure-first.md';

// Internal copies (private repo only)
const LEARN_SHALLOW = '.claude/commands/learn-shallow.md';
const LEARN_DEEP = '.claude/commands/learn-deep.md';
const KNOWLEDGE = 'docs/dev/steps/knowledge/SKILL.md';
const CLARIFY = 'docs/dev/steps/clarify/SKILL.md';
const DEBUG = 'docs/dev/steps/debug/SKILL.md';
const DEV_README = 'docs/dev/README.md';
const PRIVATE = hasRepoFile('.claude/skills');

/** Roles a learn step may have: no tester. */
const ROLE = /^(main · )?(Lead|Knowledge keeper)$|^developer$/;

describe('learn steps and roles (BR1, moved to shallow + deep)', () => {
  it('AC1: every step of shallow and deep is Lead / Knowledge keeper / developer gate — no tester', async () => {
    const problems: string[] = [];
    for (const rel of [SHALLOW, DEEP]) {
      const rows = stepRows(await read(rel));
      if (rows.length === 0) problems.push(`${rel}: no steps table`);
      for (const r of rows) if (!ROLE.test(r.who)) problems.push(`${rel} step ${r.step}: Who "${r.who}"`);
    }
    expect(problems).toEqual([]);
  });

  it('AC1: shallow has the one gate, by the developer: modules + structure', async () => {
    const gates = stepRows(await read(SHALLOW)).filter((r) => r.step.startsWith('◆'));
    expect(gates).toHaveLength(1);
    expect(gates[0]?.who).toBe('developer');
    expect(gates[0]?.line).toMatch(/module/i);
    expect(gates[0]?.line).toMatch(/structure/i);
  });

  it('AC1: shallow and deep each say no tester and no code or test changes', async () => {
    for (const rel of [SHALLOW, DEEP]) {
      const text = await read(rel);
      expect(lineWith(text, NEG, /tester/i), `${rel}: no "no tester" line`).toBeDefined();
      expect(lineWith(text, NEG, /\bcode\b/i, /\btests?\b/i), `${rel}: no "no code or test changes" line`).toBeDefined();
    }
  });
});

describe('/mk-learn-deep resume (BR2, moved to deep)', () => {
  it('AC2: each module is marked `done` before the next; the next run continues with the modules not done', async () => {
    const text = await read(DEEP);
    expect(lineWith(text, /module/i, /\bdone\b/), 'no per-module done line').toBeDefined();
    expect(lineWith(text, /continue|resume/i, /module/i, /not `?done`?/i), 'no "continue with modules not done" line').toBeDefined();
  });

  it('AC2: a module with a note that is not stale is skipped ("already known")', async () => {
    const text = await read(DEEP);
    expect(lineWith(text, /stale/i, /skip/i), 'no skip-unless-stale line').toBeDefined();
    expect(text).toMatch(/already known/i);
  });
});

describe('learn limits (BR5, moved)', () => {
  // the code map now lists each file's exports, so "entry files and exports" reads "code map + entry files"
  it('AC5: deep reads only a module\'s entry files and its exports (or its code-map md, which lists them)', async () => {
    expect(lineWith(await read(DEEP), /entry/i, /exports?|code-map\//i)).toBeDefined();
  });

  it('AC5: a module with more than ~40 files → split proposal (at the modules gate, in shallow or deep)', async () => {
    expect(lineWith(`${await read(SHALLOW)}\n${await read(DEEP)}`, /\b40\b/, /split/i)).toBeDefined();
  });

  it('AC5: shallow reads mk-knowledge, and structure-first.md when structure.md is missing', async () => {
    const text = await read(SHALLOW);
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

describe('shipped docs (BR7, moved to the split)', () => {
  it('AC7: README does not document `map --top`', async () => {
    expect(await read('README.md')).not.toMatch(/--top\b/);
  });

  // docs/ is not in the public copy
  it.skipIf(!hasRepoFile('docs/overview.md'))('AC7: overview names mk-learn in its table and has a `## 3c. /mk-learn` section', async () => {
    const text = await read('docs/overview.md');
    expect(lineWith(text, /^\|/, /mk-learn/), 'no table row for mk-learn').toBeDefined();
    expect(text).toMatch(/^## 3c\. `?\/mk-learn/m);
  });

  it('AC7: a changeset names /mk-learn-shallow (pending, or released into .changeset/pre/)', async () => {
    const files: string[] = [];
    for (const sub of ['.changeset', '.changeset/pre']) {
      if (!hasRepoFile(sub)) continue;
      const names = await readdir(path.join(REPO_ROOT, ...sub.split('/')));
      files.push(...names.filter((f) => f.endsWith('.md')).map((f) => `${sub}/${f}`));
    }
    const texts = await Promise.all(files.map((f) => read(f)));
    expect(texts.some((t) => t.includes('/mk-learn-shallow')), 'no changeset names /mk-learn-shallow').toBe(true);
  });
});

describe.skipIf(!PRIVATE)('internal /learn-shallow and /learn-deep mirror the product (BR8)', () => {
  it('AC8: same roles, one developer gate in learn-shallow, docs/dev/specs/<date>-learn…/ and the internal map', async () => {
    const shallow = await read(LEARN_SHALLOW);
    const deep = await read(LEARN_DEEP);
    const problems: string[] = [];
    for (const [rel, text] of [[LEARN_SHALLOW, shallow], [LEARN_DEEP, deep]] as const) {
      for (const r of stepRows(text)) if (!ROLE.test(r.who)) problems.push(`${rel} step ${r.step}: Who "${r.who}"`);
      if (!/docs\/dev\/specs\/<[^>]+>-learn[\w-]*\//.test(text)) problems.push(`${rel}: no docs/dev/specs/<date>-learn…/`);
      if (!text.includes('docs/dev/knowledge/')) problems.push(`${rel}: no docs/dev/knowledge/`);
      if (/\.maestrokit\/specs\//.test(text)) problems.push(`${rel}: names .maestrokit/specs/`);
    }
    if (stepRows(shallow).filter((r) => r.step.startsWith('◆') && r.who === 'developer').length !== 1) problems.push('learn-shallow: not one developer gate');
    if (!`${shallow}\n${deep}`.includes('map --top 20 --knowledge docs/dev/knowledge')) problems.push('no internal map --top 20');
    if (!deep.includes('.claude/commands/learn-shallow.md')) problems.push('learn-deep does not point to learn-shallow.md');
    expect(problems).toEqual([]);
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

  it('AC8: docs/dev/README lists /learn-shallow and /learn-deep with their files', async () => {
    const text = await read(DEV_README);
    expect(lineWith(text, /^\|/, /`\/learn-shallow`/, /\.claude\/commands\/learn-shallow\.md/)).toBeDefined();
    expect(lineWith(text, /^\|/, /`\/learn-deep`/, /\.claude\/commands\/learn-deep\.md/)).toBeDefined();
  });
});
