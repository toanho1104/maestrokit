import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gitStatus } from '../helpers/git.js';
import { runCli } from '../helpers/run-cli.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir, snapshotTree, type FixtureName } from '../helpers/temp.js';

// init: git required and the --learn flag, end to end (AC1, AC3, AC4).

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(fixture: FixtureName, options?: SetupOptions): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}
/** Isolated HOME and no git discovery above the temp root. */
async function env(s: ProjectSetup): Promise<Record<string, string>> {
  const home = await makeTempDir('mk-home-');
  cleanup.push(home);
  return { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
}
const noGit = (rel: string): boolean => rel.split('/').includes('.git');
const lastLine = (text: string): string => text.replace(/\r\n/g, '\n').trimEnd().split('\n').at(-1) ?? '';

describe('maestrokit init — git and --learn (CLI)', () => {
  it('AC1: no git → exit 1, stderr "maestrokit needs a git repository … git init", nothing written', async () => {
    const s = await project('bare', { git: false });
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toMatch(/maestrokit needs a git repository/);
    expect(r.stderr).toContain('git init');
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });

  it('AC3: --learn bogus → usage error naming --learn and its values (deep, shallow, skip), exit 2, nothing installed', async () => {
    const s = await project('bare');
    const r = await runCli(['init', '--learn', 'bogus'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--learn');
    expect(r.stderr).not.toContain('unknown option');
    for (const mode of ['deep', 'shallow', 'skip']) expect(r.stderr, mode).toContain(mode);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
  });

  it('AC4: --learn shallow → exit 0, rn-core installed, code map written, last line /mk-learn-shallow, git status clean', async () => {
    const s = await project('bare');
    const r = await runCli(['init', '--learn', 'shallow'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, '.claude', 'skills', 'rn-core', 'SKILL.md'))).toBe(true);
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'knowledge', 'map', 'files.json'))).toBe(true);
    expect(lastLine(r.stdout)).toContain('/mk-learn-shallow');
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });
});
