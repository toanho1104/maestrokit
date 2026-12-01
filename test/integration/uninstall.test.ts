import { realpathSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MaestroError } from '../../src/core/errors.js';
import { createTestIo } from '../helpers/io.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { exists, readJson, removeDir, writeText, type FixtureName } from '../helpers/temp.js';
import { runUninstall } from '../../src/commands/uninstall.js';
import { initWith, projectState, readRecord, uninstallIn, uninstallRejects } from '../helpers/update.js';

// Spec 2026-12-01-update-uninstall — `maestrokit uninstall` (BR1, BR6–BR9, AC1, AC8, AC9).

let savedCeiling: string | undefined;
beforeAll(() => {
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = realpathSync(os.tmpdir());
});
afterAll(() => {
  if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
  else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
});

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(fixture: FixtureName = 'bare', options?: SetupOptions): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const isCode = (e: unknown, code: string): boolean => e instanceof MaestroError && e.code === code;
const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`;

/** Files the flow writes into .maestrokit/ after init: all of it goes on uninstall (D244). */
async function addFlowFiles(projectDir: string): Promise<void> {
  await writeText(abs(projectDir, '.maestrokit/knowledge/index.md'), '# index\n');
  await writeText(abs(projectDir, '.maestrokit/specs/2026-01-01-x/requirements.md'), '# req\n');
  await writeText(abs(projectDir, '.maestrokit/verify-baseline.json'), '{}\n');
}

describe('uninstall without an install (BR1, AC1)', () => {
  it('AC1: no .maestrokit/install.json → NOT_INSTALLED with the message, exit code 1, nothing changed', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error } = await uninstallRejects(s.projectDir, { yes: true });
    expect(isCode(error, 'NOT_INSTALLED')).toBe(true);
    expect((error as MaestroError).message).toBe('maestrokit is not installed here (no .maestrokit/install.json)');
    expect((error as MaestroError).hint).toBe('Run maestrokit init first.');
    expect((error as MaestroError).exitCode).toBe(1);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC1: .maestrokit/ with knowledge but no install.json → NOT_INSTALLED, the knowledge is not removed', async () => {
    const s = await project();
    await addFlowFiles(s.projectDir);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error } = await uninstallRejects(s.projectDir, { yes: true });
    expect(isCode(error, 'NOT_INSTALLED')).toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC1: an invalid install.json → NOT_INSTALLED, nothing removed', async () => {
    const s = await project();
    await initWith(s.projectDir);
    await writeFile(abs(s.projectDir, '.maestrokit/install.json'), '{ broken');
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error } = await uninstallRejects(s.projectDir, { yes: true });
    expect(isCode(error, 'NOT_INSTALLED')).toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('uninstall --yes restores the project (BR6, BR8, AC8)', () => {
  it('AC8: clean RN project → tree and .git/info/exclude equal the state before init; no .claude/ left; git status clean', async () => {
    const s = await project('bare');
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initWith(s.projectDir);
    await addFlowFiles(s.projectDir);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
    expect(await exists(abs(s.projectDir, '.maestrokit'))).toBe(false);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC8: user .claude/ files, user allow rules and user exclude lines are kept byte for byte', async () => {
    const userSettings = { permissions: { allow: ['Bash(make:*)', 'Bash(git status:*)'], deny: ['Bash(rm:*)'] }, env: { FOO: '1' } };
    const s = await project('bare', {
      files: {
        '.claude/settings.json': json({ model: 'x' }),
        '.claude/settings.local.json': json(userSettings),
        '.claude/commands/my-cmd.md': '# mine\n',
        '.claude/agents/my-agent.md': '# mine\n',
        '.claude/skills/mine/SKILL.md': '# mine\n',
      },
    });
    const excludePath = await gitExcludePath(s.projectDir);
    await writeFile(excludePath, '# mine\n*.local\n');
    const before = await projectState(s.root, excludePath);
    await initWith(s.projectDir);
    expect((await readRecord(s.projectDir)).settings?.added.length).toBeGreaterThan(0);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await readFile(excludePath, 'utf8')).toBe('# mine\n*.local\n');
  });

  it('AC8: a user file inside an installed folder keeps that folder; the tool files in it go', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    await writeText(abs(s.projectDir, '.claude/skills/mk-plan/my-notes.md'), 'mine\n');
    await writeText(abs(s.projectDir, '.claude/commands/my-cmd.md'), 'mine\n');
    await uninstallIn(s.projectDir, { yes: true });
    expect(await readFile(abs(s.projectDir, '.claude/skills/mk-plan/my-notes.md'), 'utf8')).toBe('mine\n');
    expect(await exists(abs(s.projectDir, '.claude/skills/mk-plan/SKILL.md'))).toBe(false);
    expect(await readdir(abs(s.projectDir, '.claude/commands'))).toEqual(['my-cmd.md']);
    expect(await exists(abs(s.projectDir, '.claude/agents'))).toBe(false);
    expect(await exists(abs(s.projectDir, '.maestrokit'))).toBe(false);
  });

  it('AC8: a recorded file the user changed is removed too and listed', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    const rel = '.claude/commands/mk-feat.md';
    await writeFile(abs(s.projectDir, rel), 'changed by me\n');
    const { result, out } = await uninstallIn(s.projectDir, { yes: true });
    expect(await exists(abs(s.projectDir, rel))).toBe(false);
    expect(result.modified).toEqual([rel]);
    expect(out.all()).toContain(rel);
  });

  it('AC8: settings created by init with a rule the user added later → the file stays with only the user rule', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    const settingsPath = abs(s.projectDir, '.claude/settings.local.json');
    const settings = await readJson<{ permissions: { allow: string[] } }>(settingsPath);
    settings.permissions.allow.push('Bash(make:*)');
    await writeFile(settingsPath, json(settings));
    await uninstallIn(s.projectDir, { yes: true });
    expect(await readJson(settingsPath)).toEqual({ permissions: { allow: ['Bash(make:*)'] } });
  });

  it('AC8: stdout "✔ maestrokit removed" and "N files · .maestrokit/ · exclude block · N command rules"', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    const added = (await readRecord(s.projectDir)).settings?.added.length ?? -1;
    const { result, out } = await uninstallIn(s.projectDir, { yes: true });
    const lines = out.stdout().replace(/\r\n/g, '\n').split('\n');
    expect(lines).toContain('✔ maestrokit removed');
    const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
    expect(lines).toContain(`  ${plural(result.files, 'file')} · .maestrokit/ · exclude block · ${plural(added, 'command rule')}`);
    expect(result.rulesRemoved).toBe(added);
    expect(result.excludeRemoved).toBe(true);
    expect(result.files).toBeGreaterThan(0);
  });

  it('AC8: no git repo → everything installed is removed, the tree equals the state before init', async () => {
    const s = await project('bare', { git: false });
    const before = await projectState(s.root, path.join(s.root, 'no-exclude'));
    await initWith(s.projectDir);
    await addFlowFiles(s.projectDir);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, path.join(s.root, 'no-exclude'))).toEqual(before);
  });
});

describe('uninstall confirmation (BR7, AC9)', () => {
  it('AC9: no TTY and no --yes → CONFIRMATION_REQUIRED with its hint, exit code 1, nothing removed', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error } = await uninstallRejects(s.projectDir, { yes: false });
    expect(isCode(error, 'CONFIRMATION_REQUIRED')).toBe(true);
    expect((error as MaestroError).message).toBe('Refusing to remove without confirmation');
    expect((error as MaestroError).hint).toBe('Run maestrokit uninstall --yes in scripts.');
    expect((error as MaestroError).exitCode).toBe(1);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC9: stdin is a TTY but stdout is not → still refuses without --yes, nothing removed', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const out = createTestIo(s.projectDir, { stdinTTY: true, stdoutTTY: false });
    await expect(runUninstall({ cwd: s.projectDir, io: out.io, signal: new AbortController().signal, yes: false })).rejects.toSatisfy(
      (e: unknown) => isCode(e, 'CONFIRMATION_REQUIRED'),
    );
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('uninstall interrupted before it starts (BR9)', () => {
  it('AC10: an aborted signal → rejects, nothing removed', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const ac = new AbortController();
    ac.abort();
    const { error } = await uninstallRejects(s.projectDir, { yes: true, signal: ac.signal });
    expect(error).toBeInstanceOf(MaestroError);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});
