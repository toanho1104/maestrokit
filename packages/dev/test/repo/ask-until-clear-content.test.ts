import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';

// Dev edition asks until clear, and the wording fixes of the dev flow texts (AC1–AC8, AC16).
// Key-word checks with tolerant patterns: the wording may change, the behaviour is what is pinned.
const read = async (rel: string): Promise<string> => (await readFile(repoPath(`packages/dev/${rel}`), 'utf8')).replace(/\r\n/g, '\n');
const CLARIFY = 'shared/mk-clarify/SKILL.md';
const DEBUG = 'shared/mk-debug/SKILL.md';
const DOC = 'shared/mk-doc/SKILL.md';
const IMPLEMENT = 'shared/mk-implement/SKILL.md';
const KNOWLEDGE = 'shared/mk-knowledge/SKILL.md';
const RULES = 'rules/mk-rules.md';
const README = 'README.md';
const TESTING = ['tech/frameworks/react-native/rn-testing/SKILL.md', 'tech/frameworks/flutter/flutter-testing/SKILL.md'];

const lineWith = (text: string, ...res: RegExp[]): string | undefined => text.split('\n').find((l) => res.every((re) => re.test(l)));
/** The text from the first match of `re` on, `n` characters long ('' when there is no match). */
const near = (text: string, re: RegExp, n = 600): string => {
  const m = re.exec(text);
  return m === null ? '' : text.slice(m.index, m.index + n);
};
const version = (t: string): string => /^version:\s*(\S+)/m.exec(t)?.[1] ?? '0.0.0';
const atLeast = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

describe('AC1: no total cap on questions', () => {
  it.each([CLARIFY, DEBUG])('AC1: %s has no total cap', async (rel) => {
    const t = await read(rel);
    expect(t).not.toMatch(/≤ ?17|\b17\b[^.\n]*(in )?total|total[^.\n]*\b17\b/);
  });

  it.each([CLARIFY, DEBUG])('AC1: %s keeps rounds of at most 5, with options, a recommendation and a default', async (rel) => {
    const t = await read(rel);
    expect(t).toMatch(/≤ ?5/);
    expect(t).toMatch(/options?/i);
    expect(t).toMatch(/recommend/i);
    expect(t).toMatch(/default/i);
  });
});

describe('AC2: the unclear points are listed and counted', () => {
  it.each([CLARIFY, DEBUG])('AC2: %s lists the unclear points, numbered, before the first round', async (rel) => {
    const t = await read(rel);
    expect(t).toMatch(/number(ed)?[^.\n]*(unclear|points|questions)|(unclear|points|questions)[^.\n]*number(ed)?/i);
    expect(t).toMatch(/before the first round|first round[^.\n]*(list|number)|list[^.\n]*before/i);
  });

  it.each([CLARIFY, DEBUG])('AC2: %s opens each next round with how many points remain', async (rel) => {
    expect(await read(rel)).toMatch(/how many[^.\n]*(remain|left)|(remain|left)[^.\n]*how many|count of[^.\n]*(remain|left)/i);
  });
});

describe('AC3: answers are checked again; asking goes on until nothing blocks', () => {
  it.each([CLARIFY, DEBUG])('AC3: %s checks the answers again after every round (an answer can open points)', async (rel) => {
    const t = await read(rel);
    expect(t).toMatch(/(after|every|each) round[^.\n]*(answers?)[^.\n]*(check|again|re-?read|re-?scan|open)|answers?[^.\n]*(open|raise)[^.\n]*points?/i);
    expect(t).toMatch(/(until|till)[^.\n]*nothing blocks|goes? on[^.\n]*nothing blocks|nothing (still )?blocks/i);
  });

  it('AC3: mk-clarify runs the ambiguity scan together with the answer check', async () => {
    const t = await read(CLARIFY);
    expect(lineWith(t, /ambiguity scan/i, /answer/i, /(after|every|each|again|together|also)/i), 'a line tying the scan to the answers').toBeDefined();
  });

  it.each([CLARIFY, DEBUG])('AC3: %s allows an assumption in `## Open` only after the developer said to go on, or for a choice that changes no AC', async (rel) => {
    const t = await read(rel);
    const l = lineWith(t, /\bOpen\b/, /assum/i);
    expect(l, 'a line about ## Open and assumptions').toBeDefined();
    expect(l).toMatch(/without an answer|go on|goes on|proceed|said to/i);
    expect(l).toMatch(/changes? no AC|no AC/i);
  });
});

describe('AC4: backlog lines and README', () => {
  it('AC4: a backlog line holds only what the developer said, no guessed detail', async () => {
    const t = await read(CLARIFY);
    expect(near(t, /Backlog line/i, 400)).toMatch(/only[^.\n]*(developer|said|stated)|no guess|never guess|not guess/i);
  });

  it('AC4: the README does not say "≤ 5 questions" as a total', async () => {
    const t = await read(README);
    for (const l of t.split('\n').filter((x) => /≤ ?5/.test(x))) expect(l, l).toMatch(/round|per|each/i);
    expect(lineWith(t, /clarify/i, /ask/i), 'the clarify row').toBeDefined();
  });

  it('AC4: mk-clarify does not both write answers at once and write nothing while blocked', async () => {
    const t = await read(CLARIFY);
    expect(t).not.toMatch(/write answers[^.\n]*at once/i);
    expect(near(t, /^## Ask/m, 1800)).toMatch(/chat/i);
  });
});

describe('AC5: mk-doc', () => {
  it('AC5: no knowledge tree → tell the user to run the shallow learn command (both forms), do not run it', async () => {
    const t = await read(DOC);
    const l = lineWith(t, /no tree|no knowledge tree|missing|not (there|exist)/i, /learn-shallow/);
    expect(l, 'a line about a missing tree naming mk-learn-shallow').toBeDefined();
    expect(l).toContain('$mk-learn-shallow');
    expect(l).toMatch(/(do not|don't|never) run|tell|ask the user/i);
    expect(t).not.toMatch(/run the learn step first/i);
  });

  it('AC5: decisions, notes and plan are sources only when the project has them', async () => {
    expect(await read(DOC)).toMatch(/when the project has them/i);
  });

  it('AC5: changed paths map to modules through the knowledge index, not structure.md', async () => {
    const t = await read(DOC);
    const l = lineWith(t, /git diff --name-only/);
    expect(l, 'the update line').toBeDefined();
    expect(l).toMatch(/index/i);
    expect(l).not.toMatch(/structure\.md/);
  });
});

describe('AC6: flows without test-report.md', () => {
  const NO_REPORT = /(no|without|missing|absent)[^.\n]*`?test-report\.md`?|`?test-report\.md`?[^.\n]*(missing|absent|does not exist|is not there)/i;
  it('AC6: mk-implement takes the ACs from the requirements or plan, runs verify and the existing tests', async () => {
    const w = near(await read(IMPLEMENT), NO_REPORT, 700);
    expect(w, 'a passage about a missing test-report.md').not.toBe('');
    expect(w).toMatch(/requirements/i);
    expect(w).toMatch(/plan/i);
    expect(w).toMatch(/verify/i);
    expect(w).toMatch(/existing tests?/i);
  });

  it('AC6: mk-debug takes the ACs from bug.md, runs verify and the existing tests', async () => {
    const w = near(await read(DEBUG), NO_REPORT, 700);
    expect(w, 'a passage about a missing test-report.md').not.toBe('');
    expect(w).toMatch(/bug\.md/);
    expect(w).toMatch(/verify/i);
    expect(w).toMatch(/existing tests?/i);
  });
});

describe('AC7: wording', () => {
  it.each([IMPLEMENT, DEBUG])('AC7: %s says once that "the developer" is the human and "you" are the main agent in the Developer role', async (rel) => {
    const t = await read(rel);
    const l = lineWith(t, /the developer/i, /human|person|user/i, /\byou\b/i, /main agent/i, /Developer role|role of Developer|as (the )?Developer/i);
    expect(l, 'a line naming the human developer, "you" and the Developer role').toBeDefined();
    expect(t.split('\n').filter((x) => /\bthe developer\b[^.\n]*\b(is|means)\b[^.\n]*(human|person|user)/i.test(x)), 'stated once').toHaveLength(1);
  });

  it('AC7: the mk-rules scope line names the learn flows', async () => {
    const l = lineWith(await read(RULES), /These rules apply/);
    expect(l, 'the scope line').toBeDefined();
    expect(l).toMatch(/learn/i);
  });

  it.each(TESTING)('AC7: %s says the tester reads it, not the main agent', async (rel) => {
    const t = await read(rel);
    expect(t).not.toMatch(/main agent reads (it|them)/i);
    expect(t).toMatch(/(mk-tester|tester)[^.\n]*(reads?|use[sd]?)|read by[^.\n]*tester/i);
  });
});

describe('AC8: stale check and written_at_commit', () => {
  it.each([CLARIFY, RULES])('AC8: %s runs `npx maestrokit stale <module>` once per flow before a note is trusted', async (rel) => {
    const w = near(await read(rel), /stale/, 700);
    expect(w, 'a passage about stale').not.toBe('');
    expect(w).toMatch(/npx maestrokit stale/);
    expect(w).toMatch(/once/i);
    expect(w).toMatch(/changed files?/i);
    expect(w).toMatch(/say so|tell|mention|report/i);
  });

  it('AC8: mk-knowledge says written_at_commit is the commit the note was written on; the change lands in the next commit', async () => {
    const t = await read(KNOWLEDGE);
    expect(t).toMatch(/written_at_commit[^.\n]*(commit (the note|it) was written|written on|the note was written)/i);
    expect(t).toMatch(/next commit/i);
  });
});

describe('AC16: versions', () => {
  it.each([
    [CLARIFY, '1.4.2'],
    [DEBUG, '1.3.3'],
    [DOC, '1.0.1'],
    [IMPLEMENT, '1.9.1'],
    [KNOWLEDGE, '1.10.2'],
    [TESTING[0]!, '1.2.2'],
    [TESTING[1]!, '1.2.1'],
  ])('AC16: %s is bumped above its old version', async (rel, min) => {
    expect(atLeast(version(await read(rel)), min), `${rel}: ${version(await read(rel))}`).toBe(true);
  });
});
