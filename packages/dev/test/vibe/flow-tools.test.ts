import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { git, gitCommitAll } from '../helpers/git.js';
import { snapshotTree, removeDir, skipGitDir, makeTempDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';
import { HAS_VIBE, runDev, VIBE_ROOT } from './helpers.js';
import { flowProject, PART, type FlowProject } from './flow-tools-helpers.js';
import { rm } from 'node:fs/promises';

// The vibe CLI cases skip in the public copy, which has no packages/vibe.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(o: { install?: boolean } = {}): Promise<FlowProject> {
  const p = await flowProject(o);
  cleanup.push(p.root, p.env.HOME ?? '');
  return p;
}
const problems = (out: string): string[] => out.split('\n').filter((l) => l.startsWith('close-check:'));

describe('AC1: flowTools edition flag and command registration', () => {
  it('AC1: the maestrokit edition has flowTools false', () => {
    expect((maestrokit as { flowTools?: boolean }).flowTools).toBe(false);
  });

  it('AC1: maestrokit --help and `lookup x` behave as before (no such commands)', async () => {
    const cwd = await makeTempDir();
    cleanup.push(cwd);
    const help = await runDev(['--help'], cwd);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).not.toMatch(/lookup|close-check/);
    const r = await runDev(['lookup', 'x'], cwd);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toMatch(/unknown command/i);
  });

  it.skipIf(!HAS_VIBE)('AC1: the vibe edition has flowTools true', async () => {
    expect(await readFile(path.join(VIBE_ROOT, 'src', 'edition.ts'), 'utf8')).toMatch(/flowTools:\s*true/);
  });

  it.skipIf(!HAS_VIBE)('AC1: maestrokit-vibe --help lists lookup and close-check', async () => {
    const p = await project({ install: false });
    const r = await p.run(['--help']);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('lookup');
    expect(r.stdout).toContain('close-check');
  });
});

describe.skipIf(!HAS_VIBE)('lookup (CLI)', () => {
  it('AC2: prints Where we are, then the four sources in order with path:line: text hits; a missing source says none', async () => {
    const p = await project();
    await rm(path.join(p.dir, '.maestrokit', 'decisions.md'));
    const r = await p.run(['lookup', 'pasta', 'garlic']);
    expect(r.exitCode, r.stderr).toBe(0);
    const out = r.stdout.replace(/\r\n/g, '\n');
    expect(out.startsWith('## Where we are\nPhase one: cooking pasta.')).toBe(true);
    const order = ['## notes:', '## plan:', '## decisions:', '## knowledge:'].map((h) => out.indexOf(h));
    expect(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1]!))).toBe(true);
    expect(out).toMatch(/## notes: \d+ hit\(s\)/);
    expect(out).toContain('.maestrokit/notes/topics/pasta.md:2: Sauce is simmered with garlic.');
    expect(out).toContain('## decisions: none');
  });

  it('AC2: no keyword, or only 1-character words → usage error, exit 2, nothing on stdout', async () => {
    const p = await project();
    for (const words of [[], ['a'], ['a', 'b']]) {
      const r = await p.run(['lookup', ...words]);
      expect(r.exitCode, JSON.stringify(words)).toBe(2);
      expect(r.stdout).toBe('');
      expect(r.stderr).not.toMatch(/unknown command/);
      expect(r.stderr).toMatch(/keyword|usage/i);
    }
  });

  it('AC2: --json gives { where, sources: [{ name, total, hits: [{ file, line, text }] }] }', async () => {
    const p = await project();
    const r = await p.run(['lookup', 'pasta', '--json']);
    expect(r.exitCode, r.stderr).toBe(0);
    const j = JSON.parse(r.stdout) as { where: string | null; sources: { name: string; total: number; hits: { file: string; line: number; text: string }[] }[] };
    expect(j.where).toContain('Phase one: cooking pasta.');
    expect(j.sources.map((s) => s.name)).toEqual(['notes', 'plan', 'decisions', 'knowledge']);
    expect(j.sources[0]?.hits[0]).toEqual({ file: '.maestrokit/notes/topics/pasta.md', line: 1, text: 'Pasta is boiled.' });
  });
});

describe.skipIf(!HAS_VIBE)('close-check (CLI)', () => {
  it('AC3: reports committed, uncommitted and untracked source changes since Base, not files under .maestrokit/', async () => {
    const p = await project();
    await p.write('src/a.ts', 'export const a = 2;\n');
    await gitCommitAll(p.dir, 'change a');
    await p.write('src/b.ts', 'export const b = 2;\n');
    await p.write('src/c.ts', 'export const c = 1;\n');
    await p.write('.maestrokit/knowledge/modules/core.md', (await readFile(path.join(p.dir, '.maestrokit/knowledge/modules/core.md'), 'utf8')) + '\n');
    await p.status(PART);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(r.stdout).toMatch(/CHANGED src\/a\.ts/);
    expect(r.stdout).toMatch(/CHANGED src\/b\.ts/);
    expect(r.stdout).toMatch(/NEW src\/c\.ts/);
    expect(r.stdout).not.toMatch(/knowledge\/modules\/core\.md/);
  });

  it('AC3: no open part (every C5 done, or no specs folder) → usage error, exit 2', async () => {
    const p = await project();
    const none = await p.run(['close-check']);
    expect(none.exitCode).toBe(2);
    expect(none.stderr).not.toMatch(/unknown command/);
    await p.status(PART, { c5: 'done' });
    const r = await p.run(['close-check']);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).not.toMatch(/unknown command/);
    expect(r.stderr).toMatch(/open|part|C5/i);
    expect(r.stdout).not.toContain('close-check: ok');
  });

  it('AC3: several open parts → exit 2 naming them; --part picks one', async () => {
    const p = await project();
    await p.status('2026-12-09-one');
    await p.status('2026-12-09-two');
    await p.touch('.maestrokit/notes/index.md', 120);
    const r = await p.run(['close-check']);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('2026-12-09-one');
    expect(r.stderr).toContain('2026-12-09-two');
    const picked = await p.run(['close-check', '--part', '2026-12-09-two']);
    expect(picked.exitCode, picked.stdout + picked.stderr).toBe(0);
    expect(picked.stdout.trim()).toBe('close-check: ok');
  });

  it('AC3: --part names a folder that does not exist → exit 2', async () => {
    const p = await project();
    await p.status(PART);
    const r = await p.run(['close-check', '--part', 'nope']);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).not.toMatch(/unknown command|unknown option/);
    expect(r.stderr).toContain('nope');
  });

  it('AC4: knowledge: CHANGED, MISSING and NEW files each get a `close-check: knowledge …` line, exit 1', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('src/a.ts', 'export const a = 2;\n');
    await p.remove('src/b.ts');
    await p.write('src/c.ts', 'export const c = 1;\n');
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stderr).toBe(1);
    const lines = problems(r.stdout);
    expect(lines.some((l) => /knowledge.*CHANGED src\/a\.ts/.test(l))).toBe(true);
    expect(lines.some((l) => /knowledge.*MISSING src\/b\.ts/.test(l))).toBe(true);
    expect(lines.some((l) => /knowledge.*NEW src\/c\.ts/.test(l))).toBe(true);
  });

  it('AC4: notes: source changed and no notes file modified after status.md → `close-check: notes …`, exit 1', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('src/new.ts', 'export const n = 1;\n');
    await p.knowledge(['src/a.ts', 'src/b.ts', 'src/new.ts']);
    await p.touch('.maestrokit/notes/index.md', -3600);
    await p.touch('.maestrokit/notes/topics/pasta.md', -3600);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(problems(r.stdout)).toHaveLength(1);
    expect(problems(r.stdout)[0]).toMatch(/notes/);
  });

  it('AC4: notes: a notes file touched after status.md → `close-check: ok`, exit 0', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('src/new.ts', 'export const n = 1;\n');
    await p.knowledge(['src/a.ts', 'src/b.ts', 'src/new.ts']);
    await p.touch('.maestrokit/notes/topics/pasta.md', 120);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC4: notes: a `Started:` line before a notes edit → `close-check: ok`, exit 0', async () => {
    const p = await project();
    await p.status(PART, { started: new Date(Date.now() - 7_200_000).toISOString() });
    await p.write('src/new.ts', 'export const n = 1;\n');
    await p.knowledge(['src/a.ts', 'src/b.ts', 'src/new.ts']);
    await p.touch('.maestrokit/notes/topics/pasta.md', -60);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC4: notes: every notes edit older than the `Started:` line → `close-check: notes …`, exit 1', async () => {
    const p = await project();
    await p.status(PART, { started: new Date(Date.now() - 600_000).toISOString() });
    await p.write('src/new.ts', 'export const n = 1;\n');
    await p.knowledge(['src/a.ts', 'src/b.ts', 'src/new.ts']);
    await p.touch('.maestrokit/notes/index.md', -3600);
    await p.touch('.maestrokit/notes/topics/pasta.md', -3600);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(problems(r.stdout)).toHaveLength(1);
    expect(problems(r.stdout)[0]).toMatch(/notes/);
  });

  it('AC4: notes: status.md modified after the notes edit does not matter when `Started:` is earlier', async () => {
    const p = await project();
    await p.status(PART, { started: new Date(Date.now() - 7_200_000).toISOString() });
    await p.write('src/new.ts', 'export const n = 1;\n');
    await p.knowledge(['src/a.ts', 'src/b.ts', 'src/new.ts']);
    await p.touch('.maestrokit/notes/topics/pasta.md', -3600);
    await p.touch('.maestrokit/notes/index.md', -3600);
    await p.touch(`.maestrokit/specs/${PART}/status.md`, 0);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC4: notes: `Notes: none — <reason>` in status.md silences the notes check', async () => {
    const p = await project();
    await p.status(PART, { notesNone: 'wording only' });
    await p.write('src/new.ts', 'export const n = 1;\n');
    await p.knowledge(['src/a.ts', 'src/b.ts', 'src/new.ts']);
    await p.touch('.maestrokit/notes/index.md', -3600);
    await p.touch('.maestrokit/notes/topics/pasta.md', -3600);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC4: plan: plan.md without the `| ID | Item |` header → `close-check: plan …`, exit 1', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('.maestrokit/plan.md', '# Plan\n\nnothing here\n');
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(problems(r.stdout).some((l) => /plan/.test(l))).toBe(true);
  });

  it('AC4: decisions: an ID of the `Decisions at start:` line gone from decisions.md → `close-check: decisions …` naming it, exit 1', async () => {
    const p = await project();
    await p.status(PART, { decisions: ['D1', 'D2'] });
    await p.write('.maestrokit/decisions.md', '# Decisions\n\n| ID | Text |\n|---|---|\n| D1 | one |\n');
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    const line = problems(r.stdout).find((l) => /decisions/.test(l));
    expect(line).toContain('D2');
    expect(line).not.toContain('D1');
  });

  it('AC5: not installed → NOT_INSTALLED error (exit 1, on stderr)', async () => {
    const p = await project({ install: false });
    const r = await p.run(['close-check']);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toMatch(/not installed/i);
  });

  it('AC5: not a git repository → NOT_A_GIT_REPO error (exit 1)', async () => {
    const p = await project();
    await p.status(PART);
    await rm(path.join(p.dir, '.git'), { recursive: true, force: true });
    const r = await p.run(['close-check']);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toMatch(/git repo/i);
  });

  it('AC5: a Base: sha that git does not know → one problem line, exit 1', async () => {
    const p = await project();
    await p.status(PART, { base: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' });
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(problems(r.stdout)).toHaveLength(1);
    expect(problems(r.stdout)[0]).toMatch(/deadbeef|base/i);
  });

  it('AC6: lookup and close-check write nothing (every file and git state stay byte-identical)', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('src/a.ts', 'export const a = 2;\n');
    const before = await snapshotTree(p.dir, { skip: (rel) => skipGitDir(rel) });
    const gitBefore = await git(p.dir, ['status', '--porcelain', '--untracked-files=all']);
    expect((await p.run(['lookup', 'pasta', 'plan'])).exitCode).toBe(0);
    expect((await p.run(['close-check'])).exitCode).toBe(1);
    expect(await snapshotTree(p.dir, { skip: (rel) => skipGitDir(rel) })).toEqual(before);
    expect(await git(p.dir, ['status', '--porcelain', '--untracked-files=all'])).toBe(gitBefore);
  });
});

describe('AC6: no AI tokens', () => {
  it('AC6: the flow-tools sources import no AI SDK and no network client', async () => {
    const dir = repoPath('packages/core/src/flow-tools');
    const src = (await Promise.all(['lookup.ts', 'close-check.ts'].map((f) => readFile(path.join(dir, f), 'utf8')))).join('\n');
    expect(src.length).toBeGreaterThan(100);
    expect(src).not.toMatch(/anthropic|openai|node:https?|node:net\b|\bfetch\(/i);
  });
});
