import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { assistAll } from './assist-text.js';
import { HAS_VIBE, VIBE_ROOT } from './helpers.js';

// Vibe discussion fixes (AC1–AC8): a discussion stays a discussion, options inside it, the mode notice, honest time, one Knowledge notes heading.
// Tolerant key-phrase / regex checks; each rule of the always-on rule sits on one line.
const at = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
const text = (rel: string): string => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8').replace(/\r\n/g, '\n') : '');
const lines = (t: string): string[] => t.split('\n');
const section = (t: string, heading: RegExp): string => t.split(/^(?=#{1,3} )/m).find((p) => heading.test(p.split('\n')[0] ?? '')) ?? '';
const lineWith = (t: string, ...res: RegExp[]): string => lines(t).find((l) => res.every((r) => r.test(l))) ?? '';
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const version = (t: string): string => /^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '0.0.0';
const above = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
};

const RULE = 'rules/mk-assistant.md';
const RUN_RULES = 'rules/mk-rules.md';
const ASSIST = 'shared/mk-assist/SKILL.md';
const ASKING = 'shared/mk-assist/references/asking.md';
const LAYOUTS = 'shared/mk-assist/references/layouts.md';
const IMPLEMENT = 'agents/developer/skills/mk-implement/SKILL.md';

describe.skipIf(!HAS_VIBE)('AC1: a discussion never offers to start building', () => {
  it('AC1: in a discussion never offer to start building, coding or creating the app; the only step toward work is the one plan offer', () => {
    const l = lineWith(text(RULE), /discussion/i, /never|do not|don't/i, /(build|coding|code)/i, /offer/i);
    expect(l, 'a discussion line forbidding an offer to build / code').not.toBe('');
    expect(l).toMatch(/creat\w+ the app|create the app/i);
    expect(l).toMatch(/only[^\n]*plan offer|plan offer[^\n]*only|only[^\n]*offer[^\n]*plan/i);
  });

  it('AC1: a discussion answer ends with the answer itself or a question about the idea', () => {
    const l = lineWith(text(RULE), /discussion/i, /ends?/i, /question about the idea/i);
    expect(l, 'a line: discussion answer ends with the answer or a question about the idea').not.toBe('');
    expect(l).toMatch(/answer itself|the answer/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC2: a wish that is not asked for as work stays a discussion', () => {
  it('AC2: a wish or addition not asked for as work ("it would be nice to also…") is a discussion and ends with the one short question', () => {
    const l = lineWith(text(RULE), /(wish|addition|would be nice)/i, /discussion/i);
    expect(l, 'a line about a wish / addition').not.toBe('');
    expect(l).toMatch(/would be nice|also/i);
    expect(l).toMatch(/one short question|short question/i);
    expect(l).toMatch(/keep discussing/i);
    expect(l).toMatch(/make a plan|a plan/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC3: options for costly choices inside a discussion', () => {
  it('AC3: a costly-to-undo choice raised in a discussion gets 2–3 options, what each gives and costs for this idea, and a recommendation with its reason', () => {
    const l = lineWith(text(RULE), /(costly|hard) to undo/i, /(2|two)[–-](3|three) options/i);
    expect(l, 'a line with the costly choice and 2–3 options').not.toBe('');
    expect(l).toMatch(/gives?[^\n]*costs?|costs?[^\n]*gives?/i);
    expect(l).toMatch(/recommend/i);
    expect(l).toMatch(/reason/i);
    for (const k of [/web or phone/i, /framework/i, /(where )?(the )?data/i, /sign-?in/i]) expect(l, String(k)).toMatch(k);
  });

  it('AC3: an option the user named is never dismissed without its real cost', () => {
    const l = lineWith(text(RULE), /(user|they)[^\n]*named|named by the user/i, /dismiss/i);
    expect(l, 'a line about an option the user named').not.toBe('');
    expect(l).toMatch(/never/i);
    expect(l).toMatch(/real cost|its cost|cost/i);
  });

  it('AC3: a claim about a tool or framework is checked at its official docs or the installed skill first', () => {
    const l = lineWith(text(RULE), /claim/i, /(tool|framework)/i);
    expect(l, 'a line about claims on tools / frameworks').not.toBe('');
    expect(l).toMatch(/official docs?/i);
    expect(l).toMatch(/installed skill|shipped skill/i);
    expect(l).toMatch(/first|before/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC4: what the rule keeps, and its size', () => {
  const t = (): string => text(RULE);

  it('AC4: main conversation only; two modes, discussion the default; mk-assist not read in a discussion', () => {
    const opening = lines(t()).filter((l) => l.trim() !== '' && !/^#/.test(l))[0] ?? '';
    expect(opening).toMatch(/main conversation/i);
    expect(opening).toMatch(/mk-developer/);
    expect(opening).toMatch(/mk-tester/);
    expect(t()).toMatch(/two modes/i);
    expect(t()).toMatch(/discussion[^\n]*default|default[^\n]*discussion/i);
    expect(lineWith(t(), /mk-assist/i, /not read|never read|do not read/i)).not.toBe('');
  });

  it('AC4: the work-mode signals and the mk-assist path stay', () => {
    const w = lineWith(t(), /\bwork\b/i, /mk-assist\/SKILL\.md/);
    expect(w).not.toBe('');
    for (const k of [/\bplan\b/i, /build/i, /\bfix\b/i, /\bgo\b/i, /continue/i, /run is open/i, /once/i]) expect(w, String(k)).toMatch(k);
  });

  it('AC4: the lookup line, chat language, notes / knowledge pointers and the .maestrokit/-only line stay', () => {
    expect(t()).toContain('npx maestrokit-vibe lookup');
    expect(t()).toMatch(/chat language/i);
    expect(t()).toContain('.maestrokit/steps/mk-notes/SKILL.md');
    expect(t()).toContain('.maestrokit/steps/mk-knowledge/SKILL.md');
    expect(lines(t()).some((l) => /\.maestrokit\//.test(l) && /only/i.test(l) && /go/i.test(l) && /(install|scaffold)/i.test(l))).toBe(true);
  });

  it('AC4: stays at most 2100 bytes', () => {
    expect(Buffer.byteLength(t(), 'utf8')).toBeLessThanOrEqual(2100);
  });
});

describe.skipIf(!HAS_VIBE)('AC5: the notice line', () => {
  it('AC5: the rule says the first line of the first work-mode answer is the plain notice, in the chat language, before the intake line and "what I understood"', () => {
    const l = lineWith(text(RULE), /first line/i, /notice|Moving to/i);
    expect(l, 'a rule line about the notice').not.toBe('');
    expect(l).toMatch(/work/i);
    expect(l).toMatch(/chat language|user's language/i);
    expect(l).toMatch(/intake/i);
    expect(l).toMatch(/what I understood/i);
  });

  it('AC5: mk-assist §Intake says the same: the notice is the first line, before the intake line', () => {
    const s = section(text(ASSIST), /^## Intake/);
    const l = lineWith(s, /notice/i);
    expect(l, 'an Intake line about the notice').not.toBe('');
    expect(l).toMatch(/first line/i);
    expect(l).toMatch(/chat language/i);
    expect(l).toMatch(/before[^\n]*intake line|above[^\n]*intake line/i);
    expect(l).toMatch(/what I understood/i);
  });

  it('AC5: asking.md "A plan that starts from a discussion" names the notice line as the line above "what I understood"', () => {
    const s = section(text(ASKING), /discussion/i);
    expect(s).not.toBe('');
    const l = lineWith(s, /notice/i);
    expect(l, 'a line naming the notice').not.toBe('');
    expect(l).toMatch(/above|before|first/i);
    expect(l).toMatch(/what I understood/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC6: honest time', () => {
  // The run text moved to references/run.md by the assist split: read the skill and all its references.
  const run = (): string => assistAll();

  it('AC6: every ## Log line takes its time from the clock at that moment (the `date` command, since the clock-split spec the `log` command), never estimated or written by hand', () => {
    const l = lineWith(run(), /## Log|Log line|log line/i, /\bdate\b|maestrokit-vibe log/);
    expect(l, 'a The run line about the log time and `date`').not.toBe('');
    expect(l).toMatch(/clock|maestrokit-vibe log/i);
    expect(l).toMatch(/never[^\n]*(estimat)|not estimated|never[^\n]*by hand|never[^\n]*hand/i);
    expect(l).toMatch(/out of order|later|by hand/i);
  });

  it('AC6: on a resume after a break `Resumed: <ISO 8601>` is written in status.md, and in run.md for a chain', () => {
    // Since the clock-split spec the line may say `npx maestrokit-vibe log --resumed` (the tool writes status.md and run.md).
    const l = lineWith(assistAll(), /Resumed:\s*<ISO 8601>|maestrokit-vibe log --resumed/);
    expect(l, 'a mk-assist line with `Resumed: <ISO 8601>` or `log --resumed`').not.toBe('');
    expect(l).toMatch(/status\.md|log --resumed/);
    expect(l).toMatch(/run\.md|log --resumed/);
  });

  it('AC6: the run rules name the `Resumed:` line in §Status and resume', () => {
    const s = section(text(RUN_RULES), /^## Status and resume/);
    expect(s).toMatch(/Resumed:/);
    expect(s).toMatch(/status\.md/);
  });

  it('AC6: layouts Report "Minutes" counts working time only, leaves out the break before `Resumed:`, and says the run was interrupted (once / n times)', () => {
    const l = lineWith(text(LAYOUTS), /Minutes/);
    expect(l, 'the Minutes line').not.toBe('');
    // Since the clock-split spec the Minutes line may name `npx maestrokit-vibe minutes`, which does the counting.
    expect(l).toMatch(/working time|maestrokit-vibe minutes/i);
    expect(l).toMatch(/Resumed:|maestrokit-vibe minutes/);
    expect(l).toMatch(/left out|leave out|not counted|excluded|omit|maestrokit-vibe minutes/i);
    expect(l).toMatch(/interrupted/i);
    expect(l).toMatch(/once|n times|\d times|maestrokit-vibe minutes/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC7: one Knowledge notes heading', () => {
  it('AC7: mk-assist §The run says to add lines under the existing `## Knowledge notes` heading and never write the heading again', () => {
    const l = lineWith(assistAll(), /never|not/i, /heading/i, /(again|twice|second)/i);
    expect(l, 'a The run line: never write the heading again').not.toBe('');
    expect(l).toMatch(/existing/i);
  });

  it('AC7: mk-implement step 6 says the same', () => {
    const step6 = lines(text(IMPLEMENT)).find((l) => /^6\./.test(l)) ?? '';
    expect(step6).toContain('## Knowledge notes');
    expect(step6).toMatch(/existing/i);
    expect(step6).toMatch(/never[^.\n]*heading|not[^.\n]*heading[^.\n]*again/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC8: size, versions, changeset', () => {
  it('AC8: mk-assist stays at most 5200 bytes (assist split AC6; was 83 lines)', () => {
    // Replaced by the assist split AC6: the skill is capped by size, not lines.
    expect(Buffer.byteLength(text(ASSIST), 'utf8')).toBeLessThanOrEqual(5200);
  });

  it.each([
    [ASSIST, '1.9.0'],
    [IMPLEMENT, '1.2.0'],
  ])('AC8: %s has a version above %s', (rel, old) => {
    expect(above(version(text(rel)), old), `${rel} ${version(text(rel))}`).toBe(true);
  });

  it('AC8: a changeset bumps maestrokit-vibe by a patch, in plain words with no internal IDs', () => {
    const file = [repoPath('.changeset/vibe-discussion-fixes.md'), repoPath('.changeset/pre/vibe-discussion-fixes.md')].find((f) => existsSync(f)) ?? repoPath('.changeset/vibe-discussion-fixes.md');
    expect(existsSync(file), 'the changeset file').toBe(true);
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '');
    expect(m, 'front matter').not.toBeNull();
    expect(m?.[1] ?? '').toMatch(/^"maestrokit-vibe":\s*patch\s*$/m);
    expect((m?.[2] ?? '').trim().length).toBeGreaterThan(20);
    expect(m?.[2] ?? '').not.toMatch(/\b[DPQ]\d{2,3}\b|spec\.md/);
  });
});
