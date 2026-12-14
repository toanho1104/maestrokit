import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { ASSIST_DIR, assistAll, assistRefs, assistSkill } from './assist-text.js';
import { HAS_VIBE, VIBE_ROOT } from './helpers.js';

// `mk-assist` loads in parts (AC6–AC8, AC10) and the texts use the `log` / `minutes` commands (AC5).
// Tolerant key-phrase / regex checks; a rule sentence is looked up by a short distinctive fragment, never by a whole sentence.
const at = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
const text = (rel: string): string => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8').replace(/\r\n/g, '\n') : '');
const lines = (t: string): string[] => t.split('\n');
const lineWith = (t: string, ...res: RegExp[]): string => lines(t).find((l) => res.every((r) => r.test(l))) ?? '';
const section = (t: string, heading: RegExp): string => t.split(/^(?=#{1,3} )/m).find((p) => heading.test((p.split('\n')[0] ?? '').replace(/^#{1,3} /, '## '))) ?? '';
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const version = (t: string): string => /^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '0.0.0';

const REF_DIR = 'shared/mk-assist/references';
const NEW_REFS = ['run.md', 'spec.md', 'fast-path.md', 'go-back.md'] as const;
const OLD_REFS = ['asking.md', 'layouts.md', 'chain.md'] as const;
const installed = (n: string): string => `.maestrokit/steps/mk-assist/references/${n}`;
const skill = (): string => assistSkill();

/** The files of the assistant step (skill + references) that contain `re`, by name. */
const filesWith = (re: RegExp): string[] => {
  const all: Record<string, string> = { 'SKILL.md': assistSkill(), ...assistRefs() };
  return Object.entries(all).filter(([, t]) => re.test(t)).map(([n]) => n).sort();
};

describe.skipIf(!HAS_VIBE)('AC6: mk-assist keeps only what every work turn needs', () => {
  it('AC6: SKILL.md is at most 5200 bytes', () => {
    expect(Buffer.byteLength(skill(), 'utf8')).toBeLessThanOrEqual(5200);
  });

  it('AC6: the four new reference files exist, each non-empty, next to asking.md, layouts.md and chain.md', () => {
    for (const n of [...NEW_REFS, ...OLD_REFS]) expect(text(`${REF_DIR}/${n}`).trim().length, n).toBeGreaterThan(100);
  });

  it('AC6: the skill keeps the role line, Intake, Design system, Ready test and Go', () => {
    const t = skill();
    expect(t).toMatch(/never write app code or tests/i);
    for (const h of [/^## Intake/m, /^## Design system/m, /^## Ready test/m, /^## Go\b/m]) expect(t, String(h)).toMatch(h);
    expect(t).toMatch(/any clear approval/i);
  });

  it('AC6: the skill has a short "Read when" list that points to each new file by its installed path, with its moment', () => {
    const s = section(skill(), /read when/i);
    expect(s, 'a "Read when" section').not.toBe('');
    expect(lines(s).length).toBeLessThanOrEqual(14);
    expect(lineWith(s, new RegExp(installed('run.md').replace(/\./g, '\\.')), /\bgo\b|C0|before/i), 'run.md at a go, before C0').not.toBe('');
    expect(lineWith(s, new RegExp(installed('spec.md').replace(/\./g, '\\.')), /spec/i), 'spec.md when a spec is written').not.toBe('');
    expect(lineWith(s, new RegExp(installed('fast-path.md').replace(/\./g, '\\.')), /small|UI|text/i), 'fast-path.md for a small change').not.toBe('');
    expect(lineWith(s, new RegExp(installed('go-back.md').replace(/\./g, '\\.')), /undo|go back|revert/i), 'go-back.md when the user asks to undo').not.toBe('');
  });

  it('AC6: the moved sections are no longer in the skill', () => {
    for (const h of [/^## The run/m, /^## Progress list/m, /^## Fast path/m, /^## Go back/m, /^## End of every part/m, /^## Save work before/m, /^## spec\.md/m]) expect(skill(), String(h)).not.toMatch(h);
  });

  it.each([
    ['run.md', /Base: <sha>/, 'the status.md header'],
    ['run.md', /--allow-empty/, 'save work before a part'],
    ['run.md', /live task list/i, 'the progress list'],
    ['run.md', /fast run, no new tests/, 'a fast run'],
    ['run.md', /git add -A/, 'end of every part'],
    ['run.md', /a compaction/, 'resume'],
    ['spec.md', /## Acceptance criteria/, 'the spec template'],
    ['fast-path.md', /quick fix, no new tests/, 'the fast path'],
    ['go-back.md', /git revert --abort/, 'go back'],
  ])('AC6: %s holds %s (%s) and the skill does not', (file, re) => {
    expect(filesWith(re)).toContain(file);
    expect(filesWith(re)).not.toContain('SKILL.md');
  });
});

describe.skipIf(!HAS_VIBE)('AC7: nothing is lost or duplicated by the move', () => {
  // Distinctive fragments of the old skill's rule sentences; each must live in exactly one file of the step.
  it.each([
    ['SKILL.md', /^## Intake/m],
    ['SKILL.md', /learn-shallow/],
    ['SKILL.md', /any clear approval/i],
    ['SKILL.md', /^## Ready test/m],
    ['SKILL.md', /^## Design system/m],
    ['run.md', /Base: <sha>/],
    ['run.md', /Decisions at start: <IDs>/],
    ['run.md', /--allow-empty/],
    ['run.md', /live task list/i],
    ['run.md', /fast run, no new tests/],
    ['run.md', /skills add --suggested/],
    ['run.md', /git add -A/],
    ['run.md', /\(must exit 0\)|must exit 0/],
    ['run.md', /a compaction/],
    ['spec.md', /## Acceptance criteria/],
    ['spec.md', /Given … When … Then/],
    ['spec.md', /## Cause/],
    ['spec.md', /## Risks/],
    ['fast-path.md', /quick fix, no new tests/],
    ['fast-path.md', /skip the spec and the tester/],
    ['go-back.md', /git revert --abort/],
    ['go-back.md', /never[^\n]*reset --hard/i],
    ['go-back.md', /git log --format/],
  ])('AC7: %s holds %s, in exactly that one file of the step', (file, re) => {
    expect(filesWith(re)).toEqual([file]);
  });

  it('AC7: asking.md, layouts.md and chain.md stay', () => {
    for (const n of OLD_REFS) expect(Object.keys(assistRefs()), n).toContain(n);
  });

  it('AC7: the "Read when" list holds pointers only: no line of it carries a rule fragment of a moved file', () => {
    const s = section(skill(), /read when/i);
    expect(s, 'a "Read when" section').not.toBe('');
    for (const re of [/Base: <sha>/, /--allow-empty/, /git add -A/, /git revert/, /## Acceptance criteria/, /quick fix, no new tests/]) expect(s, String(re)).not.toMatch(re);
  });

  it('AC7: every .maestrokit/steps/mk-assist/references/<file>.md the shipped texts name exists in the package', () => {
    const files = [assistAll(), text('rules/mk-assistant.md'), text('rules/mk-rules.md'), text('shared/mk-new-app/SKILL.md'), text('agents/developer/skills/mk-implement/SKILL.md')];
    const named = new Set([...files.join('\n').matchAll(/\.maestrokit\/steps\/mk-assist\/references\/([A-Za-z0-9_-]+\.md)/g)].map((m) => m[1] ?? ''));
    expect(named.size).toBeGreaterThanOrEqual(7);
    for (const n of named) expect(existsSync(path.join(ASSIST_DIR, 'references', n)), n).toBe(true);
  });
});

describe.skipIf(!HAS_VIBE)('AC8: the two overlaps are settled', () => {
  it('AC8: the design-system line says the first UI part starts with mode new only when no foundation part made design-system.md', () => {
    const s = section(skill(), /^## Design system/);
    const l = lineWith(s, /design-system\.md/, /foundation/i);
    expect(l, 'a Design system line naming the foundation part').not.toBe('');
    expect(l).toMatch(/\bnew\b/i);
    expect(l).toMatch(/only|no foundation|unless|without/i);
  });

  it('AC8: "offers two things" in the ready test is replaced by a pointer to layouts.md Next', () => {
    expect(assistAll()).not.toMatch(/offers two things/i);
    const l = lineWith(section(skill(), /^## Ready test/), /layouts\.md/, /\bNext\b/);
    expect(l, 'a Ready test line pointing to layouts.md Next').not.toBe('');
  });
});

describe.skipIf(!HAS_VIBE)('AC5: the texts use the log and minutes commands', () => {
  const all = (): string => [assistAll(), text('rules/mk-rules.md')].join('\n');

  it('AC5: writing a ## Log line is done with `npx maestrokit-vibe log …` and never by hand', () => {
    const l = lineWith(all(), /npx maestrokit-vibe log\b(?! --resumed)/, /never|not/i, /by hand|hand/i);
    expect(l, 'a line: log lines come from the command, never by hand').not.toBe('');
  });

  it('AC5: no line tells the assistant to add or write a log line without the command', () => {
    const bad = lines(all()).filter((l) => /(add|write|append)[^\n]*(log line|## Log)/i.test(l) && !/maestrokit-vibe log/.test(l) && !/never[^\n]*by hand/i.test(l));
    expect(bad).toEqual([]);
  });

  it('AC5: resume runs `npx maestrokit-vibe log --resumed` first', () => {
    const l = lineWith(all(), /npx maestrokit-vibe log --resumed/);
    expect(l, 'a resume line with the command').not.toBe('');
    expect(l).toMatch(/first|before/i);
    expect(l).toMatch(/resume|continue|break/i);
  });

  it('AC5: the Report "Minutes" comes from `npx maestrokit-vibe minutes`, and a non-zero `interrupted` is said in the report', () => {
    const l = lineWith(text(`${REF_DIR}/layouts.md`), /Minutes/, /npx maestrokit-vibe minutes/);
    expect(l, 'the layouts Minutes line names the command').not.toBe('');
    expect(l).toMatch(/interrupted/i);
    expect(l).toMatch(/not 0|non-zero|more than 0|≠ ?0|above 0|> ?0|is not zero/i);
  });

  it('AC5: mk-rules §Status and resume agrees: the log line and the resume line go through the commands', () => {
    const s = section(text('rules/mk-rules.md'), /^## Status and resume/);
    expect(s).toMatch(/npx maestrokit-vibe log\b/);
    expect(s).toMatch(/log --resumed/);
    expect(s).not.toMatch(/write `Resumed: <ISO 8601>`/);
  });

  it('AC5: chain.md and the layouts agree: no hand-written Resumed: instruction is left', () => {
    for (const rel of [`${REF_DIR}/chain.md`, `${REF_DIR}/layouts.md`]) expect(text(rel), rel).not.toMatch(/write `?Resumed:/);
  });
});

describe.skipIf(!HAS_VIBE)('AC10: housekeeping', () => {
  it('AC10: mk-assist has a higher minor version than 1.9.1 (at least 1.10.0)', () => {
    const [major, minor] = version(skill()).split('.').map(Number);
    expect(major, version(skill())).toBeGreaterThanOrEqual(1);
    expect(major === 1 ? (minor ?? 0) : 99, version(skill())).toBeGreaterThanOrEqual(10);
  });

  it('AC10: npm run check:skills passes in packages/vibe', async () => {
    const r = await execa('npm', ['run', 'check:skills', '-w', 'maestrokit-vibe'], { cwd: repoPath('.'), reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, String(r.stderr).slice(-300)).toBe(0);
  });

  it('AC10: a changeset bumps maestrokit-vibe by a minor, in plain words with no internal IDs', () => {
    const file = [repoPath('.changeset/vibe-clock-split-assist.md'), repoPath('.changeset/pre/vibe-clock-split-assist.md')].find((f) => existsSync(f)) ?? repoPath('.changeset/vibe-clock-split-assist.md');
    expect(existsSync(file), 'the changeset file').toBe(true);
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '');
    expect(m, 'front matter').not.toBeNull();
    expect(m?.[1] ?? '').toMatch(/^"maestrokit-vibe":\s*minor\s*$/m);
    expect((m?.[2] ?? '').trim().length).toBeGreaterThan(20);
    expect(m?.[2] ?? '').not.toMatch(/\b[DPQ]\d{2,3}\b|spec\.md/);
  });

  it('AC10: the package list carries the four new reference files', () => {
    const dir = path.join(ASSIST_DIR, 'references');
    const present = existsSync(dir) && statSync(dir).isDirectory() ? readdirSync(dir) : [];
    for (const n of NEW_REFS) expect(present, n).toContain(n);
  });
});
