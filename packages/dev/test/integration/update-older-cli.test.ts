import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { gitExcludePath } from '../helpers/git.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { runCli } from '../helpers/run-cli.js';
import { makeTempDir, readJson, removeDir, REPO_ROOT } from '../helpers/temp.js';
import { addSkills, initWith, makeContent, projectState, readRecord, skillMd, updateIn, updateRejects } from '../helpers/update.js';

// update: an older CLI never moves a project back by accident (AC1–AC4, AC7 README clause).
// CLI cases spawn the built binary (run `npm run build` first): the recorded version is edited to be higher than the CLI's.

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});

const RECORDED = '9.9.9';
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const recordFile = (dir: string): string => abs(dir, '.maestrokit/install.json');

async function cliVersion(): Promise<string> {
  return (await readJson<{ version: string }>(path.join(REPO_ROOT, 'package.json'))).version;
}
async function env(s: ProjectSetup): Promise<Record<string, string>> {
  const home = await makeTempDir('mk-home-');
  cleanup.push(home);
  return { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
}
async function setRecordedVersion(dir: string, version: string): Promise<void> {
  const rec = await readJson<Record<string, unknown>>(recordFile(dir));
  await writeFile(recordFile(dir), `${JSON.stringify({ ...rec, packageVersion: version }, null, 2)}\n`);
}
/** A project installed by the built CLI, then marked as installed by version `recorded`. */
async function installedByCli(recorded: string = RECORDED): Promise<{ s: ProjectSetup; e: Record<string, string> }> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  const e = await env(s);
  const init = await runCli(['init', '--agent', 'claude'], { cwd: s.projectDir, env: e });
  expect(init.exitCode, init.stderr).toBe(0);
  await setRecordedVersion(s.projectDir, recorded);
  return { s, e };
}

describe('update from an older CLI (CLI, AC1, AC2, AC4)', () => {
  it('AC1: exit 1, one stderr message with both versions and --force, stdout empty, project and exclude unchanged', async () => {
    const { s, e } = await installedByCli();
    const me = await cliVersion();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const r = await runCli(['update'], { cwd: s.projectDir, env: e });
    expect(r.exitCode, r.stderr).toBe(1);
    expect(r.stderr).toContain(RECORDED);
    expect(r.stderr).toContain(me);
    expect(r.stderr).toContain('--force');
    expect(r.stderr).toContain(`maestrokit@${RECORDED}`);
    expect(r.stdout).toBe('');
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect((await readRecord(s.projectDir)).packageVersion).toBe(RECORDED);
  });

  it('AC1: the block also happens when files differ (an edited file) and still changes nothing', async () => {
    const { s, e } = await installedByCli();
    const rec = await readRecord(s.projectDir);
    const target = rec.files.find((f) => f.path.startsWith('.claude/commands/'))?.path;
    expect(target).toBeDefined();
    await writeFile(abs(s.projectDir, target!), 'my edit\n');
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const r = await runCli(['update'], { cwd: s.projectDir, env: e });
    expect(r.exitCode).toBe(1);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC2: --force goes back: exit 0, the summary says older with both versions, the record has the CLI version', async () => {
    const { s, e } = await installedByCli();
    const me = await cliVersion();
    const r = await runCli(['update', '--force'], { cwd: s.projectDir, env: e });
    expect(r.exitCode, r.stderr).toBe(0);
    const line = r.stdout.replace(/\r\n/g, '\n').split('\n').find((l) => l.includes(RECORDED));
    expect(line).toBeDefined();
    expect(line).toContain(me);
    expect(line).toContain('older');
    expect((await readRecord(s.projectDir)).packageVersion).toBe(me);
  });

  it('AC3: --force with an equal recorded version is a normal update (no "older" in the summary)', async () => {
    const { s, e } = await installedByCli(await cliVersion());
    const r = await runCli(['update', '--force'], { cwd: s.projectDir, env: e });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).not.toContain('older');
  });

  it('AC4: update --agent from an older CLI → the same block, agents and files unchanged', async () => {
    const { s, e } = await installedByCli();
    const me = await cliVersion();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const r = await runCli(['update', '--agent', 'cursor'], { cwd: s.projectDir, env: e });
    expect(r.exitCode, r.stderr).toBe(1);
    expect(r.stderr).toContain(RECORDED);
    expect(r.stderr).toContain(me);
    expect(r.stderr).toContain('--force');
    expect(r.stdout).toBe('');
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC4: skills add from an older CLI → exit 1 naming both versions, nothing added', async () => {
    const { s, e } = await installedByCli();
    const me = await cliVersion();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const r = await runCli(['skills', 'add', 'rn-core'], { cwd: s.projectDir, env: e });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain(RECORDED);
    expect(r.stderr).toContain(me);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('update version ordering (in-process, AC1, AC3, AC4)', () => {
  const V1 = { 'commands/mk-a.md': '# a v1\n', 'shared/alpha/SKILL.md': skillMd('alpha', 'v1\n') };
  async function installed(recorded: string): Promise<{ s: ProjectSetup; root: string }> {
    const s = await setupProject('node-only');
    cleanup.push(s.root);
    const root = await makeContent(V1);
    cleanup.push(root);
    await initWith(s.projectDir, { contentRoot: root, version: recorded });
    return { s, root };
  }
  const isOlder = (e: unknown): boolean => e instanceof MaestroError && e.exitCode === 1;

  it.each([
    ['0.2.0', '0.1.0'],
    ['0.1.0', '0.1.0-beta.2'], // a release is newer than its prerelease
    ['0.1.0-beta.10', '0.1.0-beta.9'], // numeric prerelease ids, not text order
    ['1.0.0', '0.9.9'],
  ])('AC1: recorded %s, CLI %s → blocked, message names both, nothing changed', async (recorded, cli) => {
    const { s, root } = await installed(recorded);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error, out } = await updateRejects(s.projectDir, { contentRoot: root, version: cli });
    expect(isOlder(error)).toBe(true);
    const message = `${(error as MaestroError).message} ${(error as MaestroError).hint ?? ''}`;
    expect(message).toContain(recorded);
    expect(message).toContain(cli);
    expect(message).toContain('--force');
    expect(out.stdout()).toBe('');
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC2: --force with an older CLI downgrades; the summary line has both versions and "older"', async () => {
    const { s, root } = await installed('0.2.0');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: root, version: '0.1.0', force: true });
    expect(result.to).toBe('0.1.0');
    expect((await readRecord(s.projectDir)).packageVersion).toBe('0.1.0');
    const line = out.stdout().split('\n').find((l) => l.includes('0.2.0'));
    expect(line).toContain('0.1.0');
    expect(line).toContain('older');
  });

  it.each([
    ['equal', '0.2.0', '0.2.0'],
    ['newer CLI', '0.1.0', '0.2.0'],
    ['prerelease → its release', '0.1.0-beta.2', '0.1.0'],
    ['prerelease → later prerelease', '0.1.0-beta.9', '0.1.0-beta.10'],
    ['recorded not semver', 'not-a-version', '0.1.0'],
    ['recorded empty', '', '0.1.0'],
  ])('AC3: %s (recorded %j, CLI %s) → not blocked, runs as before', async (_label, recorded, cli) => {
    const { s, root } = await installed(recorded);
    await expect(updateIn(s.projectDir, { contentRoot: root, version: cli })).resolves.toBeDefined();
    expect((await readRecord(s.projectDir)).packageVersion).toBe(cli);
  });

  it('AC4: runUpdate with addSkills (the path skills add uses) from an older CLI → blocked, nothing changed', async () => {
    const { s, root } = await installed('0.2.0');
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await expect(addSkills(s.projectDir, ['alpha'], { contentRoot: root, version: '0.1.0' })).rejects.toBeInstanceOf(MaestroError);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('README (AC7)', () => {
  it('AC7: the update row says an older CLI stops and --force goes back', async () => {
    const readme = await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8');
    const row = readme.split('\n').find((l) => l.startsWith('| `npx maestrokit@beta update'));
    expect(row).toBeDefined();
    expect(row).toMatch(/older/i);
    expect(row).toContain('--force');
  });
});
