import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { expectedInstall } from '../helpers/content.js';
import { gitStatus } from '../helpers/git.js';
import { INVALID_PUBSPEC_HINT, INVALID_PUBSPEC_MESSAGE, INVALID_YAML_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/setup.js';
import { ANSI_ESCAPE, runCli } from '../helpers/run-cli.js';
import { exists, listTree, makeTempDir, removeDir, snapshotTree, type FixtureName } from '../helpers/temp.js';

// Changed for git-required init (BR3): the learn step's lines (Skip: the "later" hint) follow the Done line, so it is no longer last.
const DONE_LINE = 'Done. Type `/mk-feat <description>` to start.';
const doneLine = (text: string): boolean => text.replace(/\r\n/g, '\n').split('\n').includes(DONE_LINE);

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(fixture: FixtureName, options?: SetupOptions): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}
/** Isolated HOME so a write to ~/.claude would be visible (BR1). */
async function home(): Promise<Record<string, string>> {
  const dir = await makeTempDir('mk-home-');
  cleanup.push(dir);
  return { HOME: dir, USERPROFILE: dir };
}
/** Env for a run: isolated HOME and no git discovery above the temp root. */
async function env(s: ProjectSetup): Promise<Record<string, string>> {
  return { ...(await home()), GIT_CEILING_DIRECTORIES: s.root };
}
const noGit = (rel: string): boolean => rel.split('/').includes('.git');

describe('maestrokit init — success (CLI)', () => {
  // Changed for git-required init (BR2): no stack line (no "React Native (bare)"); the Done line is no longer last.
  it('AC1/AC12: bare RN repo → exit 0, stdout has the counts and the DONE_LINE, no "Stack:" line (AC6/AC7 init-polish)', async () => {
    const s = await project('bare');
    const e = await env(s);
    const r = await runCli(['init'], { cwd: s.projectDir, env: e });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).not.toContain('Stack:');
    const expected = await expectedInstall();
    const word = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`; // AC6 (BR5): singular for 1
    expect(r.stdout).toContain(
      `${word(expected.commands.length, 'command')} · ${word(expected.agents.length, 'agent')} · ${word(expected.skills.length, 'skill')} · ${word(expected.rules.length, 'rule')}`,
    );
    expect(doneLine(r.stdout)).toBe(true);
    expect(await listTree(e.HOME ?? '')).toEqual([]);
  });

  // Removed for git-required init (BR2): "Expo repo → stdout names the expo variant" — no stack line.

  // Changed for git-required init (BR1, BR2): no "no stack" warning any more — any git folder installs silently.
  it.each([['node-only'], ['no-manifest']] as const)('AC3/AC4: %s → exit 0, no warning, common part installed', async (fixture) => {
    const s = await project(fixture);
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stderr).toBe('');
    expect(doneLine(r.stdout)).toBe(true);
    // Changed for step skills out (BR4): no stack → no skill at all, so .claude/skills/ may not exist.
    const skillsDir = path.join(s.projectDir, '.claude', 'skills');
    const skills = (await exists(skillsDir)) ? (await readdir(skillsDir)).sort() : [];
    expect(skills).toEqual((await expectedInstall()).skills);
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'stack.yaml'))).toBe(false);
  });

  // Removed for git-required init (BR1): "no git → exit 0 with a warning" — init now exits 1 (test/cli/init-learn.test.ts AC1).

  it('AC12: a git RN project prints no warning at all', async () => {
    const s = await project('bare');
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(0);
    expect(r.stderr).toBe('');
  });

  it('AC12: no ANSI codes when piped, even without NO_COLOR', async () => {
    const s = await project('node-only'); // Changed for git-required init (BR1): init needs git
    const r = await runCli(['init'], {
      cwd: s.projectDir,
      env: { ...(await env(s)), NO_COLOR: undefined, FORCE_COLOR: undefined, CI: undefined },
    });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).not.toMatch(ANSI_ESCAPE);
    expect(r.stderr).not.toMatch(ANSI_ESCAPE);
  });

  it('AC10: after init git status shows no maestrokit file', async () => {
    const s = await project('expo');
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('BR10: no prompt — init finishes with an open, silent stdin', async () => {
    const s = await project('bare');
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s), openStdin: true, timeoutMs: 20_000 });
    expect(r.timedOut).toBe(false);
    expect(r.exitCode, r.stderr).toBe(0);
  });
});

describe('maestrokit init — refusals (CLI)', () => {
  it('AC7: second init → exit 1, stderr says already installed, no file changed', async () => {
    const s = await project('bare');
    const e = await env(s);
    expect((await runCli(['init'], { cwd: s.projectDir, env: e })).exitCode).toBe(0);
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(['init'], { cwd: s.projectDir, env: e });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('already installed');
    expect(r.stdout).not.toContain(DONE_LINE);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });

  it('AC8: existing .claude/commands/mk-feat.md → exit 1, stderr lists it, nothing written', async () => {
    const s = await project('bare', { files: { '.claude/commands/mk-feat.md': 'mine\n' } });
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('.claude/commands/mk-feat.md');
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });

  it('invalid package.json → exit 1, says it is not valid JSON', async () => {
    const s = await project('bare', { files: { 'package.json': '{ nope' }, commit: false });
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('package.json is not valid JSON');
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
  });
});

describe('maestrokit init — usage (CLI, AC13)', () => {
  it('AC13: init --nope → exit 2 naming the flag, nothing written', async () => {
    const s = await project('bare');
    const r = await runCli(['init', '--nope'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--nope');
    expect(await exists(path.join(s.projectDir, '.claude'))).toBe(false);
  });

  it('AC13: init --help → exit 0, usage on stdout, nothing written', async () => {
    const s = await project('bare');
    const r = await runCli(['init', '--help'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toMatch(/Usage: maestrokit init/);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
  });
});

// Flutter init — CLI behavior (stdout summary, stderr warnings, exit codes)
// Changed for git-required init (BR2): no stack detection — the Flutter app / plugin / Dart package / empty folder / RN+Flutter cases
// (stack line, stack skills, warnings) were removed; a pubspec project installs like any other (init-git-learn.test.ts AC2).
describe('maestrokit init — Flutter (CLI)', () => {
  const flutterProject = (pubspec: string): Promise<ProjectSetup> =>
    project('no-manifest', { files: { 'pubspec.yaml': pubspec, 'lib/main.dart': MAIN_DART } });

  it('AC6: invalid pubspec.yaml → exit 1, message and hint on stderr, nothing written', async () => {
    const s = await flutterProject(INVALID_YAML_PUBSPEC);
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain(INVALID_PUBSPEC_MESSAGE);
    expect(r.stderr).toContain(INVALID_PUBSPEC_HINT);
    expect(r.stdout).not.toContain(DONE_LINE);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });

});

// init allowlist — CLI behavior of the settings merge (AC4, AC8)
describe('maestrokit init — command rules (CLI)', () => {
  const INVALID_WARNING = '.claude/settings.local.json is not valid — no command rules added';

  // Changed in stack-free core (AC5): 6 always rules + `npx tsc`, `npx jest` from the seeded commands (no scripts in the fixture).
  // Changed for git-required init (BR2): no seeded commands → the 6 always rules only; the Done line is no longer last.
  // Changed for fix flow-allow-rules (AC1): + git hash-object, git rev-parse, tail, grep → 10 always rules.
  it('AC8: Expo repo → exit 0, stdout has "  10 command rules added to .claude/settings.local.json" and the Done line', async () => {
    const s = await project('expo');
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.replace(/\r\n/g, '\n').split('\n')).toContain('  10 command rules added to .claude/settings.local.json');
    expect(doneLine(r.stdout)).toBe(true);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC4: invalid .claude/settings.local.json → exit 0, warning on stderr only, file unchanged', async () => {
    const text = '{ "permissions": ';
    const s = await project('bare', { files: { '.claude/settings.local.json': text } });
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stderr).toContain(INVALID_WARNING);
    expect(r.stdout).not.toContain(INVALID_WARNING);
    expect(r.stdout).not.toMatch(/command rules? added/);
    expect(await readFile(path.join(s.projectDir, '.claude', 'settings.local.json'), 'utf8')).toBe(text);
    expect(doneLine(r.stdout)).toBe(true);
  });
});
