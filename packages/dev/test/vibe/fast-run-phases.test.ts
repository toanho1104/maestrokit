import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { setupProject } from '../helpers/setup.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { assistAll, assistSection } from './assist-text.js';
import { HAS_VIBE, runVibe, VIBE_ROOT } from './helpers.js';

// Vibe: the phase list and the fast run choice in mk-assist, README and changeset (AC1–AC9).
// Checks use meaning-bearing key words, not whole sentences, so the wording can stay compact.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const read = async (p: string): Promise<string> => (await readFile(p, 'utf8')).replace(/\r\n/g, '\n');
const ASSIST = path.join(VIBE_ROOT, 'shared', 'mk-assist', 'SKILL.md');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const section = (t: string, heading: RegExp): string => {
  const parts = t.split(/^(?=## )/m);
  return parts.find((p) => heading.test(p.split('\n')[0] ?? '')) ?? '';
};
const BASE_VERSION = '1.4.0';
// The go and tester details may sit in the references next to mk-assist (a missing file reads as '').
const assistText = (): Promise<string> => Promise.resolve(assistAll()); // the skill and every file of its references/

describe.skipIf(!HAS_VIBE)('mk-assist: phase list and fast run (vibe)', () => {
  it('AC1: a progress-list section: task list, phases, who works, one in progress, status.md, updated after a user message, none for tester on a fast run', () => {
    const s = assistSection(/progress|phase/i); // moved to references/run.md by the assist split
    expect(s, 'a section whose heading says progress or phase').not.toBe('');
    expect(s).toMatch(/task list/i);
    expect(s).toMatch(/phase/i);
    for (const who of ['assistant', 'tester', 'developer']) expect(s, who).toMatch(new RegExp(who, 'i'));
    expect(s).toMatch(/design/i);
    expect(s).toMatch(/one\b[^.\n]*\bin progress|in progress[^.\n]*\bone\b|only one/i);
    expect(s).toMatch(/status\.md/);
    expect(s).toMatch(/chat language/i);
    expect(s).toMatch(/(after|when)[^.\n]*(user|message)[^.\n]*(answer|reply|update)|(answer|reply)[^.\n]*message[^.\n]*update|update[^.\n]*again/i);
    expect(s).toMatch(/fast[^.\n]*(no|without|skip|omit)[^.\n]*tester|no tester[^.\n]*phase|tester[^.\n]*(left out|omit|skip|not listed)/i);
  });

  it('AC2: the go section: one ready part runs, several → ask once (all in plan order, or which), then ask once whether the tester joins', async () => {
    const t = await assistText();
    const s = section(t, /^## Go\b/);
    expect(s).not.toBe('');
    expect(s).toMatch(/phrase/i);
    expect(s).toMatch(/tester/i);
    expect(s).toMatch(/ask once|once/i);
    expect(s).toMatch(/several/i);
    expect(s).toMatch(/plan order/i);
    expect(s).toMatch(/chat language|user's language/i);
    expect(s).not.toMatch(/two go phrases/i);
  });

  it('AC3: the tester is never forced; for the first app, money, login, stored data and bug fixes it is always recommended with a reason', async () => {
    const t = await assistText();
    expect(t).not.toMatch(/always the full run/i);
    expect(t).not.toMatch(/keep the tester/i);
    for (const re of [/create the app|first app/i, /payment|money/i, /login|account/i, /stored|user data|data/i, /bug/i]) expect(t, String(re)).toMatch(re);
    const line = t.split('\n').find((l) => /payment|money/i.test(l) && /login|account/i.test(l) && /bug/i.test(l));
    expect(line, 'one list line with payments, login and bug fixes').toBeDefined();
    expect(line).toMatch(/recommend/i);
    expect(line).toMatch(/reason/i);
    expect(line).toMatch(/create the app|first/i);
    expect(line).toMatch(/stored|data/i);
  });

  it('AC4: a fast run keeps the spec, skips the tester steps and tester rows, runs verify, then reviews, close-check, commit, and reports "fast run, no new tests"', () => {
    const t = assistAll();
    expect(t).toContain('fast run, no new tests');
    const s = t; // the run text moved to references/run.md: read the skill plus its references
    expect(s).toMatch(/fast run/i);
    const fastLine = s.split('\n').filter((l) => /fast run/i.test(l)).join('\n');
    expect(fastLine).toMatch(/spec/i);
    expect(fastLine).toMatch(/tester/i);
    expect(fastLine).toMatch(/verify/);
    expect(fastLine).toMatch(/existing tests/i);
    expect(fastLine).toMatch(/row|step table|status\.md/i);
    expect(fastLine).toMatch(/review/i);
    expect(fastLine).toMatch(/close-check/);
  });

  it('AC5: the small UI / text fast path stays with its quick fix report line', () => {
    const t = assistAll();
    expect(t).toMatch(/^#{1,3} Fast path/m);
    const s = assistSection(/^## Fast path/);
    expect(s).toMatch(/small UI|UI \/ text/i);
    expect(s).toMatch(/skip the spec and the tester/i);
    expect(s).toContain('quick fix, no new tests');
    // ends on verify exiting 0, then the part commit (the close-check needs a part with status.md)
    expect(s).toMatch(/verify[^\n]*exits 0[\s\S]*commit/i);
  });

  it('AC6: at most 5200 bytes (assist split AC6, was 85 lines), a minor version bump over 1.4.0, description names the fast run and the progress list', async () => {
    const t = await read(ASSIST);
    expect(Buffer.byteLength(t, 'utf8')).toBeLessThanOrEqual(5200);
    const v = /^version:\s*(\d+)\.(\d+)\.(\d+)/m.exec(frontmatter(t));
    expect(v, 'a semver version').not.toBeNull();
    const [major, minor] = [Number(v?.[1]), Number(v?.[2])];
    const [bMajor, bMinor] = BASE_VERSION.split('.').map(Number) as [number, number];
    expect(major).toBe(bMajor);
    expect(minor).toBeGreaterThan(bMinor);
    const desc = /^description:\s*(.*)$/m.exec(frontmatter(t))?.[1] ?? '';
    expect(desc).toMatch(/fast run/i);
    expect(desc).toMatch(/progress|phase/i);
  });

  it('AC6: npm run check:skills passes in packages/vibe', async () => {
    const r = await execa('npm', ['run', 'check:skills', '-w', 'maestrokit-vibe'], { cwd: repoPath('.'), reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, String(r.stderr).slice(-300)).toBe(0);
  });

  it('AC7: README "What happens in a part" offers a run without the tester and recommends tests for the risky parts; Quick fixes stays', async () => {
    const t = await read(path.join(VIBE_ROOT, 'README.md'));
    const s = section(t, /What happens in a part/);
    expect(s).not.toBe('');
    expect(s).toMatch(/fast run/i);
    expect(s).toMatch(/without the tester|no tester|skips? the tester/i);
    expect(s).toMatch(/recommend/i);
    expect(s).not.toMatch(/always get the full run|always the full run/i);
    for (const re of [/payment|money/i, /login|account/i, /bug/i]) expect(s, String(re)).toMatch(re);
    const q = section(t, /Quick fixes/);
    expect(q).toMatch(/skips the spec and the tester/i);
    expect(q).toMatch(/existing tests/i);
  });

  it('AC8: the installed step skill is the package file and carries the fast run and phase list text', async () => {
    const s = await setupProject('bare', {});
    const home = await makeTempDir('mk-home-');
    cleanup.push(s.root, home);
    const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
    const r = await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const stepDir = path.join(s.projectDir, '.maestrokit', 'steps', 'mk-assist');
    expect(await read(path.join(stepDir, 'SKILL.md'))).toBe(await read(ASSIST));
    // The fast run and the progress list moved to references/run.md (assist split): read the installed skill plus its installed references.
    const installed = assistAll(stepDir);
    expect(installed).toContain('fast run, no new tests');
    expect(installed).toMatch(/task list/i);
  });

  it('AC9: a changeset for maestrokit-vibe, minor, plain text without internal IDs', async () => {
    // Released: the changeset moves from .changeset/ to .changeset/pre/.
    const pending = repoPath('.changeset/vibe-fast-run.md');
    const t = await read(existsSync(pending) ? pending : repoPath('.changeset/pre/vibe-fast-run.md'));
    const fm = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(t);
    expect(fm, 'front matter and body').not.toBeNull();
    expect(fm?.[1]).toMatch(/^"maestrokit-vibe":\s*minor\s*$/m);
    const body = fm?.[2] ?? '';
    expect(body.trim().length).toBeGreaterThan(20);
    expect(body).toMatch(/fast run/i);
    expect(body).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
