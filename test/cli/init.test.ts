import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { expectedInstall } from '../helpers/content.js';
import { gitStatus } from '../helpers/git.js';
import {
  DART_PUBSPEC, DART_STACK_SKILLS, FLUTTER_APP_PUBSPEC, FLUTTER_CORE_SKILLS, FLUTTER_PLUGIN_PUBSPEC, INVALID_PUBSPEC_HINT,
  INVALID_PUBSPEC_MESSAGE, INVALID_YAML_PUBSPEC, MAIN_DART, OLD_PUBSPEC_WARNINGS, PLUGIN_STACK_SKILLS, PUBSPEC_WARNINGS,
} from '../helpers/pubspec.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/setup.js';
import { ANSI_ESCAPE, runCli } from '../helpers/run-cli.js';
import { exists, listTree, makeTempDir, removeDir, snapshotTree, type FixtureName } from '../helpers/temp.js';

const DONE_LINE = 'Done. Type `/mk-feat <description>` to start.'; // last line of a successful init
const NO_GIT_WARNING = 'not a git repository — files are not hidden from git';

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
const lastLine = (text: string): string => text.replace(/\r\n/g, '\n').trimEnd().split('\n').at(-1) ?? '';
const noGit = (rel: string): boolean => rel.split('/').includes('.git');

describe('maestrokit init — success (CLI)', () => {
  it('AC1/AC12: bare RN repo → exit 0, stdout names stack + variant and counts, ends with the DONE_LINE (AC6/AC7 init-polish)', async () => {
    const s = await project('bare');
    const e = await env(s);
    const r = await runCli(['init'], { cwd: s.projectDir, env: e });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/react[ -]?native/i);
    expect(r.stdout).toMatch(/bare/i);
    const expected = await expectedInstall('bare');
    const word = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`; // AC6 (BR5): singular for 1
    expect(r.stdout).toContain(
      `${word(expected.commands.length, 'command')} · ${word(expected.agents.length, 'agent')} · ${word(expected.skills.length, 'skill')} · ${word(expected.rules.length, 'rule')}`,
    );
    expect(lastLine(r.stdout)).toBe(DONE_LINE);
    expect(await listTree(e.HOME ?? '')).toEqual([]);
  });

  it('AC2: Expo repo → stdout names the expo variant', async () => {
    const s = await project('expo');
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/expo/i);
    expect(lastLine(r.stdout)).toBe(DONE_LINE);
  });

  it.each([['node-only'], ['no-manifest']] as const)('AC3/AC4: %s → exit 0, warning on stderr only, common part installed', async (fixture) => {
    const s = await project(fixture);
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stderr.trim()).not.toBe('');
    expect(lastLine(r.stdout)).toBe(DONE_LINE);
    const skills = (await readdir(path.join(s.projectDir, '.claude', 'skills'))).sort();
    expect(skills).toEqual((await expectedInstall(null)).skills);
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'stack.yaml'))).toBe(false);
  });

  it('AC5/AC12: no git → exit 0, the not-a-git-repository warning on stderr and not on stdout', async () => {
    const s = await project('bare', { git: false });
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stderr).toContain(NO_GIT_WARNING);
    expect(r.stdout).not.toContain('not a git repository');
    expect(lastLine(r.stdout)).toBe(DONE_LINE);
    expect(await exists(path.join(s.repoDir, '.git'))).toBe(false);
  });

  it('AC12: a git RN project prints no warning at all', async () => {
    const s = await project('bare');
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(0);
    expect(r.stderr).toBe('');
  });

  it('AC12: no ANSI codes when piped, even without NO_COLOR', async () => {
    const s = await project('node-only', { git: false });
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
describe('maestrokit init — Flutter (CLI)', () => {
  const flutterProject = (pubspec: string): Promise<ProjectSetup> =>
    project('no-manifest', { files: { 'pubspec.yaml': pubspec, 'lib/main.dart': MAIN_DART } });

  it('AC1: Flutter app → exit 0, stdout "Stack: Flutter (app)", no warning, Flutter skills installed, git clean', async () => {
    const s = await flutterProject(FLUTTER_APP_PUBSPEC);
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('Stack: Flutter (app)');
    expect(r.stderr).toBe('');
    expect(lastLine(r.stdout)).toBe(DONE_LINE);
    const skills = (await readdir(path.join(s.projectDir, '.claude', 'skills'))).sort();
    for (const n of FLUTTER_CORE_SKILLS) expect(skills, n).toContain(n);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  // Changed in Dart package / Flutter plugin support (BR1–BR4): pure Dart and plugins now get a stack, a label and a new warning.
  it.each([
    ['AC3: pure Dart pubspec', DART_PUBSPEC, 'Stack: Dart (package)', PUBSPEC_WARNINGS.dart, DART_STACK_SKILLS],
    ['AC3: empty pubspec', '', 'Stack: Dart (package)', PUBSPEC_WARNINGS.dart, DART_STACK_SKILLS],
    ['AC1: Flutter plugin pubspec', FLUTTER_PLUGIN_PUBSPEC, 'Stack: Flutter (plugin)', PUBSPEC_WARNINGS.plugin, PLUGIN_STACK_SKILLS],
  ] as const)('%s → exit 0, stdout names the stack, its warning on stderr only, its stack skills', async (_label, pubspec, stackLine, warning, stackSkills) => {
    const s = await flutterProject(pubspec);
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain(stackLine);
    expect(r.stderr).toContain(warning);
    expect(r.stdout).not.toContain(warning);
    for (const old of OLD_PUBSPEC_WARNINGS) expect(r.stderr, old).not.toContain(old);
    expect(lastLine(r.stdout)).toBe(DONE_LINE);
    const skills = (await readdir(path.join(s.projectDir, '.claude', 'skills'))).sort();
    expect(skills).toEqual([...new Set([...(await expectedInstall(null)).skills, ...stackSkills])].sort());
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'stack.yaml'))).toBe(true);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC5: empty folder → exit 0, the combined warning on stderr', async () => {
    const s = await project('no-manifest');
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stderr).toContain(PUBSPEC_WARNINGS.none);
    expect(r.stdout).not.toContain(PUBSPEC_WARNINGS.none);
  });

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

  it('AC7: react-native package.json + Flutter pubspec → exit 0, stdout names React Native, not Flutter', async () => {
    const s = await project('bare', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC } });
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('Stack: React Native (bare)');
    expect(r.stdout).not.toContain('Flutter');
  });
});

// init allowlist — CLI behavior of the settings merge (AC4, AC8)
describe('maestrokit init — command rules (CLI)', () => {
  const INVALID_WARNING = '.claude/settings.local.json is not valid — no command rules added';

  it('AC8: Expo repo → exit 0, stdout has "  14 command rules added to .claude/settings.local.json", Done stays last', async () => {
    const s = await project('expo');
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.replace(/\r\n/g, '\n').split('\n')).toContain('  14 command rules added to .claude/settings.local.json');
    expect(lastLine(r.stdout)).toBe(DONE_LINE);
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
    expect(lastLine(r.stdout)).toBe(DONE_LINE);
  });
});
