import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { assistSection } from './assist-text.js';
import { HAS_VIBE, packList, VIBE_ROOT } from './helpers.js';

// Vibe "talk first, then run": the shipped texts (asking, layouts, chain, rules, agents, skills, README, changeset).
// Tolerant key-word patterns: they fail on the old text and do not force one exact sentence.
const at = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
/** A shipped file as text, '' when it is missing (so an assertion, not ENOENT, reports it). */
const text = (rel: string): string => (rel === 'ASSIST_ALL' ? assistAll() : existsSync(at(rel)) ? readFileSync(at(rel), 'utf8').replace(/\r\n/g, '\n') : '');
const lineCount = (t: string): number => t.replace(/\n$/, '').split('\n').length;
const lines = (t: string): string[] => t.split('\n');
const section = (t: string, heading: RegExp): string => t.split(/^(?=## )/m).find((p) => heading.test(p.split('\n')[0] ?? '')) ?? '';
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const version = (t: string): string => /^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '0.0.0';
const atLeast = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

const ASSIST = 'shared/mk-assist/SKILL.md';
const ASKING = 'shared/mk-assist/references/asking.md';
const LAYOUTS = 'shared/mk-assist/references/layouts.md';
const CHAIN = 'shared/mk-assist/references/chain.md';
const ASSISTANT_RULE = 'rules/mk-assistant.md';
const RUN_RULES = 'rules/mk-rules.md';
const DEVELOPER = 'agents/developer/mk-developer.md';
const TESTER = 'agents/tester/mk-tester.md';
const IMPLEMENT = 'agents/developer/skills/mk-implement/SKILL.md';
const TEST = 'agents/tester/skills/mk-test/SKILL.md';
const NEW_APP = 'shared/mk-new-app/SKILL.md';
const NOTES = 'shared/mk-notes/SKILL.md';
const KNOWLEDGE = 'shared/mk-knowledge/SKILL.md';
const LEARN = 'shared/mk-learn/SKILL.md';
const DESIGN = 'shared/mk-design-system/SKILL.md';
const GUARD = 'hooks/flow-guard.mjs';
// Reference files the assist split added (a missing file reads as ''): the run, the spec template, the fast path, go back.
const RUN_REF = 'shared/mk-assist/references/run.md';
const SPEC_REF = 'shared/mk-assist/references/spec.md';
const FAST_REF = 'shared/mk-assist/references/fast-path.md';
const BACK_REF = 'shared/mk-assist/references/go-back.md';
const ASSIST_ALL = 'ASSIST_ALL';

/** The assistant's whole text: the skill and all its reference files. */
const assistAll = (): string => [ASSIST, ASKING, LAYOUTS, CHAIN, RUN_REF, SPEC_REF, FAST_REF, BACK_REF].map((f) => (existsSync(at(f)) ? readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n') : '')).join('\n');
/** Every shipped markdown file of the flow. */
const flowAll = (): string => [ASSIST_ALL, ASSISTANT_RULE, RUN_RULES, DEVELOPER, TESTER, IMPLEMENT, TEST, NEW_APP, NOTES, KNOWLEDGE, LEARN, DESIGN].map(text).join('\n');

const REFS: [string, string][] = [
  ['asking.md', ASKING],
  ['layouts.md', LAYOUTS],
  ['chain.md', CHAIN],
];

describe.skipIf(!HAS_VIBE)('AC14: reference files and size caps', () => {
  it.each(REFS)('AC14: references/%s exists, is not empty and has at most 45 lines', (_n, rel) => {
    const t = text(rel);
    expect(t.trim().length, `${rel} missing or empty`).toBeGreaterThan(0);
    expect(lineCount(t), rel).toBeLessThanOrEqual(45);
  });

  it('AC14: the reference files are agent-neutral and name no internals of this repo', () => {
    for (const [, rel] of REFS) {
      const t = text(rel);
      expect(t.length, `${rel} missing`).toBeGreaterThan(0);
      expect(t, rel).not.toContain('.claude/');
      expect(t, rel).not.toMatch(/\b[DPQ]\d{2,3}\b|docs\/dev\/|packages\/|toanho1104|\b\d{4}-\d{2}-\d{2}-[a-z]/);
    }
  });

  it('AC14: mk-assist stays within 5200 bytes (assist split AC6; was 85 lines and 9400 bytes); mk-assist and mk-notes versions are above the old ones', () => {
    const t = text(ASSIST);
    const size = Buffer.byteLength(t, 'utf8');
    expect(size, `${size} bytes`).toBeLessThanOrEqual(5200);
    expect(atLeast(version(t), '1.7.3'), version(t)).toBe(true);
    expect(atLeast(version(text(NOTES)), '1.0.2'), version(text(NOTES))).toBe(true);
  });

  it('AC14: mk-assist points to each reference file with the moment to read it', () => {
    const t = text(ASSIST);
    const hit = (file: string, when: RegExp): string => lines(t).find((l) => l.includes(`references/${file}`) && when.test(l)) ?? '';
    expect(hit('asking.md', /ready test|unclear|ask|question/i), 'asking.md with its moment').not.toBe('');
    expect(hit('layouts.md', /plan|summary|report/i), 'layouts.md with its moment').not.toBe('');
    expect(hit('chain.md', /more than one|several|chain|go\b/i), 'chain.md with its moment').not.toBe('');
  });

  it('AC14: R6 of the run rules names the stopped-part commit and its revert; the plan states gain `stopped`', () => {
    const r6 = lines(text(RUN_RULES)).filter((l) => /R6/.test(l)).join('\n');
    expect(r6).toMatch(/stopped/i);
    expect(r6).toContain('git revert --no-edit');
    const states = lines(text(NOTES)).find((l) => /draft/.test(l) && /ready/.test(l) && /done/.test(l)) ?? '';
    expect(states).toMatch(/stopped/);
  });

  it('AC14: init and the package list carry the reference files (npm pack)', async () => {
    const files = await packList(VIBE_ROOT);
    for (const [, rel] of REFS) expect(files, rel).toContain(rel);
  });
});

describe.skipIf(!HAS_VIBE)('AC1-AC4: asking.md', () => {
  it('AC1: ask only what is costly to undo or changes the scope; name, wording, colours and icon are chosen and named as chosen', () => {
    const t = text(ASKING);
    expect(t).toMatch(/costly to undo|hard to undo|expensive to undo|cannot be undone|costly to change/i);
    expect(t).toMatch(/scope/i);
    expect(t).toMatch(/(kind of app|where (the )?data|account|money|first version)/i);
    expect(lines(t).some((l) => /name|wording/i.test(l) && /colou?r/i.test(l) && /icon/i.test(l))).toBe(true);
    expect(t).toMatch(/(chosen|choose|pick)[^\n]*(name|say|tell|state|mention)|name[^\n]*as chosen|named as chosen/i);
  });

  it('AC1: "whatever the user sees must be asked" is gone from the assistant text', () => {
    expect(assistAll()).not.toMatch(/whatever the user sees or does[^\n]*must be asked/i);
    expect(assistAll()).not.toMatch(/never the user sees/i);
  });

  it('AC2: every first-list point gets a fate (asked, moved to a named part, left out) and each question sits in the latest part that needs it', () => {
    const t = text(ASKING);
    expect(t).toMatch(/fate|each point|every point/i);
    expect(t).toMatch(/\basked\b/i);
    expect(t).toMatch(/moved to|move[sd]? to/i);
    expect(t).toMatch(/left out|leave out|out of the first version/i);
    expect(t).toMatch(/latest part/i);
  });

  it('AC3: the ready test runs again after every round, on the answers and on the fixed angles; the draft count is an estimate', () => {
    const t = text(ASKING);
    expect(t).toMatch(/(after (every|each) round)|(every|each) round[^\n]*again/i);
    expect(t).toMatch(/answers?/i);
    expect(t).toMatch(/empty state/i);
    expect(t).toMatch(/first use/i);
    expect(t).toMatch(/gets in|sign.?in|log.?in|entry/i);
    expect(t).toMatch(/(kept|saved|stored|remember)[^\n]*(closes|closed|restart)|after the app (closes|is closed)/i);
    expect(t).toMatch(/wrong or missing input|invalid input|missing input/i);
    expect(t).toMatch(/first screen/i);
    expect(t).toMatch(/librar(y|ies)/i);
    expect(t).toMatch(/estimate/i);
  });

  it('AC4: a round goes into the assistant\'s own question dialog tool: at most 4 per call, a fifth in a second call, recommended first, multi-select', () => {
    const t = text(ASKING);
    expect(t).toMatch(/dialog/i);
    expect(t).toMatch(/\b(4|four)\b[^\n]*question|question[^\n]*\b(4|four)\b/i);
    expect(t).toMatch(/fifth|5th|second call/i);
    expect(t).toMatch(/recommended[^\n]*first|first[^\n]*recommended/i);
    expect(t).toMatch(/multi-?select/i);
  });

  it('AC4: the dialog tool is named by its role, not by one agent\'s tool name', () => {
    const t = text(ASKING);
    expect(t.length).toBeGreaterThan(0);
    expect(t).not.toMatch(/AskUserQuestion|request_user_input|ask_user/i);
  });

  it('AC4: no dialog tool → numbered text, lettered options, a reply hint; unchanged: 5 per round, 3 normal rounds, all yes → zero questions', () => {
    const t = assistAll();
    expect(t).toMatch(/no (question )?dialog tool|without a dialog|no dialog/i);
    expect(t).toMatch(/numbered/i);
    expect(t).toMatch(/letter/i);
    expect(t).toMatch(/reply hint|hint (how|on how) to (reply|answer)|how to (reply|answer)/i);
    expect(t).toMatch(/(≤|at most|up to) ?5 questions|5 questions per round/i);
    expect(t).toMatch(/3 rounds|three rounds/i);
    expect(t).toMatch(/zero questions/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC5: layouts.md', () => {
  it('AC5: names the question round, plan table, spec summary and report (AC7 of the discussion foundation: three fixed layouts, the question round keeps one line)', () => {
    const t = text(LAYOUTS);
    expect(t).toMatch(/question round/i);
    expect(t).toMatch(/plan table/i);
    expect(t).toMatch(/spec summary/i);
    expect(t).toMatch(/report/i);
    expect(t).toMatch(/chat language/i);
    expect(t).toMatch(/empty[^\n]*(left out|omit|skip)|(left out|omit|skip)[^\n]*empty/i);
  });

  it('AC5: the plan table has part, state and points to ask', () => {
    const t = text(LAYOUTS);
    expect(t).toMatch(/\bpart\b/i);
    expect(t).toMatch(/\bstate\b/i);
    expect(t).toMatch(/points to ask/i);
  });

  it('AC5: the spec summary has What you will see, Chosen for you, Technical (≤ 3 lines) and Needs your permission (libraries, installs, where the code is kept)', () => {
    const t = text(LAYOUTS);
    for (const h of ['What you will see', 'Chosen for you', 'Technical', 'Needs your permission']) expect(t, h).toContain(h);
    expect(t).toMatch(/(≤|at most|up to) ?3 lines|3 lines/i);
    expect(t).toMatch(/librar/i);
    expect(t).toMatch(/install/i);
    expect(t).toMatch(/where the code (is )?kept|code is kept|git/i);
  });

  it('AC5: the report has done, how to try, minutes, restore point; a chain has one row per part and Errors', () => {
    const t = text(LAYOUTS);
    expect(t).toMatch(/how to try/i);
    expect(t).toMatch(/minutes/i);
    expect(t).toMatch(/restore point/i);
    expect(t).toMatch(/one row per part/i);
    expect(t).toMatch(/\bErrors\b/);
  });

  it('AC5: "Next" offers 2–4 things (written only with two or more real choices or a go phrase) to do now with the phrase to type, the recommended first with its reason', () => {
    const t = text(LAYOUTS);
    expect(t).toMatch(/\bNext\b/);
    expect(t).toMatch(/(2|two)[–-](4|four)/);
    expect(t).toMatch(/phrase/i);
    expect(t).toMatch(/recommended[^\n]*(first|reason)|reason[^\n]*recommended/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC6-AC8: before a go, ready parts, the tester', () => {
  it.each([ASSISTANT_RULE, ASSIST])('AC6: %s says that until a go only .maestrokit/ is written: no install, scaffold, app file or toolchain download', (rel) => {
    const t = text(rel);
    expect(t).toMatch(/(until|before)[^\n]*\bgo\b|nothing runs until|until the user/i);
    expect(lines(t).some((l) => /\.maestrokit\//.test(l) && /(only|nothing (else|but))/i.test(l) && /(install|scaffold|toolchain|app file)/i.test(l)), `${rel}: a line with only .maestrokit/ and install / scaffold`).toBe(true);
  });

  it('AC7: a clarified part gets spec.md and becomes ready, with no status.md yet; the summary offers to analyse the next part or to run', () => {
    const t = assistAll();
    expect(t).toMatch(/ready/);
    expect(lines(t).some((l) => /status\.md/.test(l) && /(no|not|without|before)/i.test(l) && /(run|start)/i.test(l) && /ready|spec\.md/i.test(l))).toBe(true);
    expect(t).toMatch(/analy[sz]e the next part|next part[^\n]*analy[sz]e/i);
  });

  it('AC8: one ready part → it runs; several → ask once: all in plan order, or which', () => {
    const t = assistAll();
    expect(t).toMatch(/one `?ready`? part|single `?ready`? part|exactly one/i);
    expect(t).toMatch(/several/i);
    expect(t).toMatch(/ask once|once/i);
    expect(t).toMatch(/all[^\n]*plan order|plan order/i);
    expect(t).toMatch(/\bwhich\b/i);
  });

  it('AC8: the tester is asked once and never forced; a risky part always gets a recommendation with a one-line reason', () => {
    const t = assistAll();
    expect(lines(t).some((l) => /tester/i.test(l) && /(never forced|not forced|nothing is forced|optional|not mandatory|the user decides)/i.test(l))).toBe(true);
    const risky = lines(t).find((l) => /money|payment/i.test(l) && /login|account/i.test(l) && /bug/i.test(l)) ?? '';
    expect(risky, 'one line listing money, login and bug fixes').not.toBe('');
    expect(risky).toMatch(/recommend/i);
    expect(risky).toMatch(/reason/i);
    expect(risky).toMatch(/first app|create the app|first/i);
    expect(risky).toMatch(/stored|user data|data/i);
  });

  it('AC8: "always the full run" and "keep the tester" are replaced, also for a single part', () => {
    const t = assistAll();
    expect(t).not.toMatch(/always the full run/i);
    expect(t).not.toMatch(/keep the tester/i);
    expect(t).not.toMatch(/even on a fast go/i);
    expect(t).not.toMatch(/two go phrases/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC9-AC12: chain.md, progress list, resume', () => {
  it('AC9: run.md holds Tester:, Started:, Next: and the table | Part | State | Minutes | Commit | Note | with the five states', () => {
    const t = text(CHAIN);
    expect(t).toContain('.maestrokit/run.md');
    for (const k of ['Tester:', 'Started:', 'Next:']) expect(t, k).toContain(k);
    expect(t).toContain('| Part | State | Minutes | Commit | Note |');
    for (const s of ['todo', 'in-progress', 'done', 'stopped', 'skipped']) expect(t, s).toContain(s);
  });

  it('AC9: each part keeps its own spec folder, status.md, close-check and commit; the spec\'s file paths are checked against the tree before a part starts', () => {
    const t = text(CHAIN);
    expect(t).toMatch(/spec folder|own spec/i);
    expect(t).toContain('status.md');
    expect(t).toContain('close-check');
    expect(t).toMatch(/commit/i);
    expect(t).toMatch(/(file )?paths?[^\n]*(tree|earlier parts|changed)|(tree|earlier parts)[^\n]*(file )?paths?/i);
  });

  it('AC10: no question and no chat report between parts; at most 3 lines per part go to run.md', () => {
    const t = text(CHAIN);
    expect(t).toMatch(/no question/i);
    expect(t).toMatch(/between parts/i);
    expect(t).toMatch(/(≤|at most|up to) ?3 lines|3 lines/i);
  });

  it('AC10: after 2 fix rounds the error goes under ## Errors in status.md; commit `<part> (stopped)` then git revert --no-edit; the rows become stopped; the chain goes on', () => {
    const t = text(CHAIN);
    expect(t).toMatch(/2 fix rounds|two fix rounds|after 2|after two/i);
    expect(t).toContain('## Errors');
    expect(t).toContain('(stopped)');
    expect(t).toContain('git revert --no-edit');
    expect(t).toMatch(/C5/);
    expect(t).toMatch(/goes on|continues|carries on|keeps going/i);
  });

  it('AC10: a part that builds on a stopped part is skipped (stays ready); the chain ends early only for the four named causes', () => {
    const t = text(CHAIN);
    expect(t).toMatch(/builds on[^\n]*skipped|skipped[^\n]*builds on/i);
    expect(t).toMatch(/stays? `?ready`?/i);
    expect(t).toMatch(/untouched app|fails its checks|baseline/i);
    expect(t).toMatch(/network/i);
    expect(t).toMatch(/secret/i);
    expect(t).toMatch(/git identity|identity/i);
  });

  it('AC11: one part → its phases; a chain → one list: finished = one entry, running = its phases, waiting = one entry; live task list tool', () => {
    const t = assistAll();
    expect(t).toMatch(/Part \d+\/\d+/);
    expect(t).toMatch(/finished|done/i);
    expect(t).toMatch(/waiting/i);
    expect(t).toMatch(/design[^\n]*(only|not written|spec is not)/i);
    expect(t).toMatch(/task list/i);
  });

  it('AC12: status.md `Next:` has the form <step> — <what> — read: <files>, is rewritten after every step, with a line under ## Log (time · step · result)', () => {
    const t = flowAll();
    expect(t).toMatch(/Next:[^\n]*<step>[^\n]*<what>[^\n]*read:[^\n]*<files>/);
    expect(t).toContain('## Log');
    expect(t).toMatch(/time[^\n]*step[^\n]*result/i);
    expect(t).toMatch(/after every step|each step|every step/i);
  });

  it('AC12: a new session, a compaction or "continue" reads run.md Next:, then the part\'s status.md Next:; an in-progress step is done again from its start, keeping the files on disk', () => {
    const t = flowAll();
    expect(t).toMatch(/continue/i);
    expect(t).toMatch(/compaction/i);
    expect(lines(t).some((l) => /run\.md/.test(l) && /Next:/.test(l) && /status\.md/.test(l))).toBe(true);
    expect(t).toMatch(/in-progress[^\n]*(again|from (its|the) start|redo|restart)|(again|redo|restart)[^\n]*in-progress/i);
    expect(t).toMatch(/files on disk|keep(ing)? the files/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC15: changeset and README', () => {
  const body = (f: string): { fm: string; body: string } => {
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
    return { fm: m?.[1] ?? '', body: m?.[2] ?? '' };
  };
  const changesets = (): { file: string; fm: string; body: string }[] => {
    const out: { file: string; fm: string; body: string }[] = [];
    for (const d of [repoPath('.changeset'), repoPath('.changeset/pre')]) {
      if (!existsSync(d)) continue;
      for (const n of readdirSync(d).filter((x) => x.endsWith('.md') && x !== 'README.md')) out.push({ file: n, ...body(path.join(d, n)) });
    }
    return out;
  };

  it('AC15: one changeset: maestrokit-vibe minor about several parts, one go and resuming; plain words; the dev edition is not listed', () => {
    const hits = changesets().filter((c) => /^["']?maestrokit-vibe["']?:\s*minor\s*$/m.test(c.fm) && /(several|chain|all (the )?parts|one go)/i.test(c.body) && /(resum|continue)/i.test(c.body));
    expect(hits.map((h) => h.file), 'one changeset for maestrokit-vibe (minor) on chains and resume').toHaveLength(1);
    const c = hits[0]!;
    expect(c.fm).not.toMatch(/^["']?maestrokit["']?:/m);
    expect(c.body.trim().length).toBeGreaterThan(20);
    expect(c.body).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });

  it('AC15: the README says in at most 4 lines: talk through several parts, run them in one go, resume after a break', () => {
    const t = text('README.md');
    const block = t.split(/\n\s*\n/).find((p) => /several parts/i.test(p)) ?? '';
    expect(block, 'a block about several parts').not.toBe('');
    expect(lines(block.trim()).length).toBeLessThanOrEqual(4);
    expect(block).toMatch(/one go|in one go|all at once/i);
    expect(block).toMatch(/resume|continue/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC13: the guard and close-check texts', () => {
  it('AC13: the guard script reads run.md and a stopped / skipped C5 row', () => {
    const t = text(GUARD);
    expect(t).toMatch(/run\.md/);
    expect(t).toMatch(/stopped/);
    expect(t).toMatch(/skipped/);
    expect(t).toMatch(/Paused:/);
  });
});

describe.skipIf(!HAS_VIBE)('AC16: review items of the vibe flow texts, by meaning', () => {
  it('first-app tester: the tester of the "create the app" part writes its tests after the scaffold exists', () => {
    const t = [ASSIST_ALL, NEW_APP, TEST, TESTER, DEVELOPER, IMPLEMENT, CHAIN].map(text).join('\n');
    expect(lines(t).some((l) => /(scaffold)/i.test(l) && /(test)/i.test(l) && /(after|once|then|exists)/i.test(l) && /(tester|tests)/i.test(l) && /(first|create the app)/i.test(l))).toBe(true);
  });

  it.each([DEVELOPER, IMPLEMENT])('developer branches: %s says what to do without test-report.md (fast run) and without spec files (fast path)', (rel) => {
    const t = text(rel);
    expect(t).toMatch(/(no|without|missing|absent|does not exist|not there)[^\n]*test-report\.md|test-report\.md[^\n]*(missing|absent|does not exist|not there|no tester|fast run)/i);
    expect(t).toMatch(/fast path|no spec|without (a )?spec|no `?spec\.md/i);
  });

  it('steps C0–C5 are defined in exactly one shipped file, one line each', () => {
    const files = [ASSIST, ASKING, LAYOUTS, CHAIN, RUN_REF, SPEC_REF, FAST_REF, BACK_REF, ASSISTANT_RULE, RUN_RULES, DEVELOPER, TESTER, IMPLEMENT, TEST, NEW_APP, NOTES].filter((f) => {
      const t = text(f);
      return ['C0', 'C1', 'C2', 'C3', 'C4', 'C5'].every((c) => new RegExp(`^[-*|\\s]*\`?${c}\\b`, 'm').test(t));
    });
    expect(files, 'files with a C0..C5 definition').toHaveLength(1);
  });

  it('.gitignore: one owner is stated and it matches the edit guard (assistant may write it, or the developer does)', () => {
    const guard = text(GUARD);
    const allowsMain = /\.gitignore/.test(guard);
    const lns = lines(assistAll() + '\n' + text(NEW_APP) + '\n' + text(DEVELOPER) + '\n' + text(IMPLEMENT)).filter((l) => /\.gitignore/.test(l));
    expect(lns.length, 'a line about .gitignore').toBeGreaterThan(0);
    if (allowsMain) expect(lns.some((l) => /assistant/i.test(l))).toBe(true);
    else {
      expect(lns.some((l) => /developer/i.test(l)), 'the developer owns .gitignore').toBe(true);
      expect(lns.filter((l) => /make sure a `\.gitignore` exists/i.test(l) && !/developer/i.test(l))).toEqual([]);
    }
  });

  it('first part: it creates plan.md and a notes file before close-check needs them', () => {
    const t = [ASSIST_ALL, CHAIN, NOTES, NEW_APP, LAYOUTS].map(text).join('\n');
    expect(lines(t).some((l) => /plan\.md/.test(l) && /notes/i.test(l) && /(creat|write|start)/i.test(l) && /(first|before close-check|close-check)/i.test(l))).toBe(true);
  });

  it('developer file: no "merge and push"; the spec template has a Cause for a bug', () => {
    expect(text(DEVELOPER)).not.toMatch(/merge,? and push|merge and push/i);
    const a = text(ASSIST_ALL) + text(CHAIN) + text(LAYOUTS);
    expect(a).toMatch(/Cause/);
  });

  it('the fast path carries ## Knowledge notes', () => {
    const fast = assistSection(/^## Fast path/);
    expect(fast, 'a Fast path section').not.toBe('');
    expect(fast).toContain('## Knowledge notes');
  });

  it('the status layout carries ## Knowledge notes', () => {
    const t = assistAll();
    expect(lines(t).some((l) => /status\.md/.test(l) && /## Knowledge notes/.test(l)) || assistSection(/^## The run|^## Run\b/i).includes('## Knowledge notes')).toBe(true);
  });

  it('the index Note column and where design-system.md is first written are stated', () => {
    const k = [KNOWLEDGE, LEARN, DESIGN, ASSIST_ALL].map(text).join('\n');
    expect(k).toMatch(/\bNote\b[^\n]*column|column[^\n]*\bNote\b|\| Note \|/i);
    expect(lines(k).some((l) => /design-system\.md/.test(l) && /first/i.test(l) && /(written|created|made)/i.test(l))).toBe(true);
  });

  it('structure.md: the format check-structure reads (a table whose Folder column holds backticked paths) is stated', () => {
    const k = [KNOWLEDGE, LEARN, ASSIST_ALL, NEW_APP].map(text).join('\n');
    expect(lines(k).some((l) => /structure\.md/.test(l) && /table/i.test(l) && /backtick/i.test(l))).toBe(true);
    expect(k).toMatch(/Folder/);
  });

  it('"Go back" marks the notes of the reverted code to refresh', () => {
    const g = assistSection(/^## Go back/);
    expect(g, 'a Go back section').not.toBe('');
    expect(g).toMatch(/(knowledge|tree|module note)/i);
    expect(g).toMatch(/refresh|stale|out of date|re-?read/i);
  });

  it('developer and tester are told the stack skill folder and the *-core / *-testing split', () => {
    for (const files of [[DEVELOPER, IMPLEMENT], [TESTER, TEST]]) {
      const t = files.map(text).join('\n');
      expect(t, files.join(',')).toMatch(/-core/);
      expect(t, files.join(',')).toMatch(/-testing/);
      expect(t, files.join(',')).toMatch(/skills? (folder|directory)|skills\//i);
    }
  });

  it('first part: skills add --suggested runs right after the scaffold (already true today)', () => {
    const s = section(text(NEW_APP), /^## After the scaffold/);
    expect(s).toContain('skills add --suggested');
  });

  it('the fast path and the Codex agent files name the run rules', () => {
    const fast = assistSection(/^## Fast path/);
    expect(fast).toMatch(/mk-rules|run rules/i);
    expect(text(DEVELOPER) + text(IMPLEMENT)).toMatch(/mk-rules|run rules/i);
    expect(text(TESTER) + text(TEST)).toMatch(/mk-rules|run rules/i);
  });

  it('the developer is told to read mk-new-app §Scaffold when the spec is a "create the app" part', () => {
    const t = text(DEVELOPER) + text(IMPLEMENT);
    expect(t).toMatch(/mk-new-app/);
  });
});
