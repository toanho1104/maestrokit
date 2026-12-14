import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { setupProject } from '../helpers/setup.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { assistSection } from './assist-text.js';
import { HAS_VIBE, runVibe, VIBE_ROOT } from './helpers.js';

// Vibe: the phase list uses the agent's own live task tool, never chat text (AC1–AC5).
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const read = async (p: string): Promise<string> => (await readFile(p, 'utf8')).replace(/\r\n/g, '\n');
const ASSIST = path.join(VIBE_ROOT, 'shared', 'mk-assist', 'SKILL.md');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const atLeast = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};
// The progress list moved to references/run.md: read the section from the skill and all its references.

describe.skipIf(!HAS_VIBE)('mk-assist: progress list uses the live task tool (vibe)', () => {
  it('AC1: shows the phases with the agent\'s own live task-list tool, one entry per phase, status updated as work moves', () => {
    const s = assistSection(/^## Progress list/);
    expect(s, 'a "## Progress list" section').not.toBe('');
    expect(s).toMatch(/(own|built-in)[^.\n]*\blive\b[^.\n]*task[- ]list tool|\blive\b[^.\n]*task[- ]list tool/i);
    expect(s).toMatch(/one entry (per|for each|for every) phase|an entry (per|for each) phase/i);
    expect(s).toMatch(/status[^.\n]*(update|change|mark)|(update|mark)[^.\n]*status|as (the )?work moves/i);
  });

  it('AC1: never writes the list as text in the chat', () => {
    const s = assistSection(/^## Progress list/);
    expect(s).toMatch(/never[^.\n]*(text|plain)[^.\n]*chat|never[^.\n]*chat[^.\n]*(text|message)|not as (plain )?text in the chat|never write the list as/i);
  });

  it('AC2: the five phases, one in progress, update after a user message and the fast-run rule are still there', () => {
    const s = assistSection(/^## Progress list/);
    for (const w of ['assistant', 'tester', 'developer', 'design', 'tests', 'code', 'check', 'review']) expect(s, w).toMatch(new RegExp(w, 'i'));
    expect(s).toMatch(/only one in progress|one in progress/i);
    expect(s).toMatch(/status\.md/);
    expect(s).toMatch(/after you answer a user message[^.\n]*update|update[^.\n]*again/i);
    expect(s).toMatch(/fast run[^.\n]*no tester|no tester[^.\n]*phase/i);
  });

  it('AC3: at most 5200 bytes (assist split AC6, was 85 lines) and version at least 1.5.2', async () => {
    const t = await read(ASSIST);
    expect(Buffer.byteLength(t, 'utf8')).toBeLessThanOrEqual(5200);
    expect(atLeast(/^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '0.0.0', '1.5.2')).toBe(true);
  });

  it('AC3: npm run check:skills passes in packages/vibe', async () => {
    const r = await execa('npm', ['run', 'check:skills', '-w', 'maestrokit-vibe'], { cwd: repoPath('.'), reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, String(r.stderr).slice(-300)).toBe(0);
  });

  it('AC3: the installed step skill is the package file', async () => {
    const s = await setupProject('bare', {});
    const home = await makeTempDir('mk-home-');
    cleanup.push(s.root, home);
    const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
    const r = await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const installed = await read(path.join(s.projectDir, '.maestrokit', 'steps', 'mk-assist', 'SKILL.md'));
    expect(installed).toBe(await read(ASSIST));
    expect(atLeast(/^version:\s*(\S+)/m.exec(frontmatter(installed))?.[1] ?? '0.0.0', '1.5.2')).toBe(true);
  });

  it('AC4: names no tool of a single agent', async () => {
    const t = await read(ASSIST);
    for (const name of ['TaskCreate', 'TaskUpdate', 'TodoWrite', 'update_plan']) expect(t, name).not.toContain(name);
  });

  it('AC5: the existing vibe changeset stays plain text without internal IDs and no new changeset mentions the task list', async () => {
    const pending = repoPath('.changeset/vibe-fast-run.md');
    const t = await read(existsSync(pending) ? pending : repoPath('.changeset/pre/vibe-fast-run.md'));
    const body = /^---\n[\s\S]*?\n---\n([\s\S]*)$/.exec(t)?.[1] ?? '';
    expect(body.trim().length).toBeGreaterThan(20);
    expect(body).not.toMatch(/\b[DPQ]\d{2,3}\b/);
    expect(body).not.toMatch(/`/);
    const dir = repoPath('.changeset');
    const loose = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md') : [];
    for (const f of loose) expect(await read(path.join(dir, f)), f).not.toMatch(/task[- ]list|progress list/i);
  });
});
