import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { runCli } from '../helpers/run-cli.js';
import { exists, makeTempDir, removeDir, snapshotTree } from '../helpers/temp.js';

// Spec 2026-12-01-update-uninstall — the built binary: exit codes and streams (BR1, BR4, BR7, BR8).
const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(): Promise<ProjectSetup> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  return s;
}
async function env(s: ProjectSetup): Promise<Record<string, string>> {
  const home = await makeTempDir('mk-home-');
  cleanup.push(home);
  return { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
}
const NOT_INSTALLED = 'maestrokit is not installed here (no .maestrokit/install.json)';
const noGit = (rel: string): boolean => rel.split('/').includes('.git');

describe('maestrokit update / uninstall without an install (CLI, AC1)', () => {
  it.each([['update'], ['uninstall', '--yes']])('AC1: %s → exit 1, NOT_INSTALLED message and hint on stderr, nothing changed', async (...args) => {
    const s = await project();
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(args, { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain(NOT_INSTALLED);
    expect(r.stderr).toContain('Run maestrokit init first.');
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });
});

describe('maestrokit update (CLI, AC7)', () => {
  it('AC7: update right after init → exit 0, "Already up to date (maestrokit <v>)." on stdout', async () => {
    const s = await project();
    const e = await env(s);
    expect((await runCli(['init'], { cwd: s.projectDir, env: e })).exitCode).toBe(0);
    const version = (await runCli(['--version'], { cwd: s.projectDir, env: e })).stdout.trim();
    const r = await runCli(['update'], { cwd: s.projectDir, env: e });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain(`Already up to date (maestrokit ${version}).`);
  });

  it('AC3: update --force is accepted → exit 0', async () => {
    const s = await project();
    const e = await env(s);
    await runCli(['init'], { cwd: s.projectDir, env: e });
    const r = await runCli(['update', '--force'], { cwd: s.projectDir, env: e });
    expect(r.exitCode).toBe(0);
  });
});

describe('maestrokit uninstall (CLI, AC8, AC9)', () => {
  it('AC9: no TTY and no --yes → exit 1, "Refusing to remove without confirmation", nothing removed', async () => {
    const s = await project();
    const e = await env(s);
    await runCli(['init'], { cwd: s.projectDir, env: e });
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(['uninstall'], { cwd: s.projectDir, env: e, openStdin: true, timeoutMs: 15_000 });
    expect(r.timedOut).toBe(false);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('Refusing to remove without confirmation');
    expect(r.stderr).toContain('Run maestrokit uninstall --yes in scripts.');
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });

  it('AC8: uninstall --yes → exit 0, "✔ maestrokit removed", the project equals the state before init', async () => {
    const s = await project();
    const e = await env(s);
    const before = await snapshotTree(s.root, { skip: noGit });
    await runCli(['init'], { cwd: s.projectDir, env: e });
    const r = await runCli(['uninstall', '--yes'], { cwd: s.projectDir, env: e });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain('✔ maestrokit removed');
    expect(r.stdout).toMatch(/^ {2}\d+ files? · \.maestrokit\/ · exclude block · \d+ command rules?$/m);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });

  it('BR6–BR8: --help lists update and uninstall', async () => {
    const s = await project();
    const r = await runCli(['--help'], { cwd: s.projectDir, env: await env(s) });
    expect(r.stdout).toMatch(/^\s+update\b/m);
    expect(r.stdout).toMatch(/^\s+uninstall\b/m);
  });
});
