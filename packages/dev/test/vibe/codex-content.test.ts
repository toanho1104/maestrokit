import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { assistAll } from './assist-text.js';
import { HAS_VIBE, VIBE_ROOT } from './helpers.js';

// AC7 (agent-neutral vibe content), AC8 (README), AC9 (changeset): text checks by key words, no CLI.
const BASE = '063e5cd'; // the commit the part branched from
const at = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
const text = (rel: string): string => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8').replace(/\r\n/g, '\n') : '');
const lines = (rel: string): number => text(rel).replace(/\n$/, '').split('\n').length;
const version = (src: string): number[] => (/^version:\s*(\d+)\.(\d+)\.(\d+)/m.exec(src)?.slice(1, 4) ?? ['0', '0', '0']).map(Number);
const newer = (a: number[], b: number[]): boolean => a[0]! !== b[0]! ? a[0]! > b[0]! : a[1]! !== b[1]! ? a[1]! > b[1]! : a[2]! > b[2]!;

const ASSIST = 'shared/mk-assist/SKILL.md';
const IMPLEMENT = 'agents/developer/skills/mk-implement/SKILL.md';
const TEST = 'agents/tester/skills/mk-test/SKILL.md';
const AGENTS = ['agents/developer/mk-developer.md', 'agents/tester/mk-tester.md'];

describe.skipIf(!HAS_VIBE)('AC7: vibe content is agent-neutral', () => {
  it('AC7: mk-assist names the agents mk-tester / mk-developer and no .claude/agents path; the skill is at most 5200 bytes (assist split AC6, was 85 lines)', () => {
    const t = assistAll();
    expect(t).toContain('mk-tester');
    expect(t).toContain('mk-developer');
    expect(t).not.toContain('.claude/');
    expect(Buffer.byteLength(text(ASSIST), 'utf8')).toBeLessThanOrEqual(5200);
  });

  it('AC7: the developer and tester agent files name stack skills as "the project\'s stack skills", with no .claude/skills path', () => {
    for (const f of AGENTS) {
      expect(text(f), f).toContain("project's stack skills");
      expect(text(f), f).not.toContain('.claude/');
    }
  });

  it('AC7: the implement and test skills have no .claude path and stay within 80 lines', () => {
    for (const f of [IMPLEMENT, TEST]) {
      expect(text(f), f).not.toContain('.claude/');
      expect(lines(f), f).toBeLessThanOrEqual(80);
    }
    expect(text(IMPLEMENT)).toContain("project's stack skills");
  });

  it('AC7: every skill whose text changed since the branch point has a higher version (mk-assist must have changed)', async () => {
    for (const f of [ASSIST, IMPLEMENT, TEST]) {
      const old = await execa('git', ['show', `${BASE}:packages/vibe/${f}`], { cwd: repoPath('.'), reject: false });
      if (old.exitCode !== 0) return; // base commit not in this clone (e.g. a shallow or public copy)
      const was = String(old.stdout).replace(/\r\n/g, '\n').trimEnd();
      if (f === ASSIST) expect(text(f).trimEnd(), f).not.toBe(was);
      if (text(f).trimEnd() !== was) expect(newer(version(text(f)), version(was)), `${f} version`).toBe(true);
    }
  });
});

describe.skipIf(!HAS_VIBE)('AC8: the vibe README', () => {
  it('AC8: the "You need / Agent" rows mention Codex as experimental next to Claude Code', () => {
    const readme = text('README.md');
    const rows = readme.split('\n').filter((l) => /^\|\s*\*\*(You need|Agent)\*\*/.test(l));
    expect(rows).toHaveLength(2);
    expect(rows.join('\n')).toMatch(/Codex/);
    expect(rows.join('\n')).toMatch(/experimental/i);
    expect(rows.join('\n')).toMatch(/Claude Code/);
    expect(readme).not.toMatch(/Claude Code only/);
  });

  it('AC8: a Codex section gives the init command, the /hooks trust step and the missing edit guard', () => {
    const readme = text('README.md');
    const m = /^#{2,3} [^\n]*Codex[^\n]*\n([\s\S]*?)(?=^#{2,3} |(?![\s\S]))/m.exec(readme);
    expect(m, 'a heading with Codex').not.toBeNull();
    const section = m?.[1] ?? '';
    expect(section).toContain('npx maestrokit-vibe@beta init --agent codex');
    expect(section).toContain('/hooks');
    expect(section).toMatch(/no edit guard/i);
    expect(section.split('\n').length).toBeLessThanOrEqual(15);
  });
});

describe('AC9: the changeset', () => {
  // Released: the changeset moves from .changeset/ to .changeset/pre/.
  const file = [repoPath('.changeset/vibe-codex.md'), repoPath('.changeset/pre/vibe-codex.md')].find((f) => existsSync(f)) ?? repoPath('.changeset/vibe-codex.md');
  it.skipIf(!existsSync(repoPath('.changeset')))('AC9: the vibe-codex changeset (.changeset/ or .changeset/pre/) is a minor bump of maestrokit-vibe, in plain words, no internal IDs', () => {
    expect(existsSync(file)).toBe(true);
    const t = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const fm = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(t);
    expect(fm, 'frontmatter').not.toBeNull();
    expect((fm?.[1] ?? '').trim()).toBe('"maestrokit-vibe": minor');
    const body = fm?.[2] ?? '';
    expect(body).toMatch(/Codex/);
    expect(body.trim().length).toBeGreaterThan(20);
    expect(body).not.toMatch(/\b[PDQ]\d{2,3}\b|spec\.md|`/);
  });
});

describe.skipIf(!HAS_VIBE)('F2: the new-app step keeps the Codex files too', () => {
  const NEW_APP = 'shared/mk-new-app/SKILL.md';
  it('F2: mk-new-app says to keep .codex/ and the maestrokit block of AGENTS.md untouched, next to .maestrokit/ and .claude/', () => {
    const t = text(NEW_APP);
    expect(t).toContain('.maestrokit/');
    expect(t).toContain('.claude/');
    expect(t).toContain('.codex/');
    expect(t).toContain('AGENTS.md');
    expect(lines(NEW_APP)).toBeLessThanOrEqual(80);
  });

  it('F2: the mk-new-app version is higher than at the branch point', async () => {
    const old = await execa('git', ['show', `${BASE}:packages/vibe/${NEW_APP}`], { cwd: repoPath('.'), reject: false });
    if (old.exitCode !== 0) return;
    expect(newer(version(text(NEW_APP)), version(String(old.stdout)))).toBe(true);
  });
});
