import type * as FsPromises from 'node:fs/promises';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaestroError } from '../../src/core/errors.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { initIn, initRejects, setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { exists, readBytesOrNull, removeDir, snapshotTree } from '../helpers/temp.js';

// spec 2026-12-01-init-allowlist AC7 (BR7): the settings write is the last step of placing (P3).
// TV-04: a real failure at that exact point cannot be produced with real fs, so the first write that lands on
// `.claude/settings.local.json` (directly, or a temp file named after it that is then renamed) is let through
// and then fails with EIO — the file on disk is already changed when the error hits, which is the hard case.
const fault = vi.hoisted(() => ({ armed: false, hit: false }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  const isSettings = (file: unknown): boolean =>
    (typeof file === 'string' || file instanceof URL) && path.basename(String(file)).startsWith('settings.local.json');
  const fail = (): never => {
    fault.armed = false;
    fault.hit = true;
    throw Object.assign(new Error('EIO: injected settings write failure'), { code: 'EIO' });
  };
  const writeFileFaulty: typeof real.writeFile = async (file, ...rest) => {
    const hit = fault.armed && isSettings(file);
    await real.writeFile(file, ...rest);
    if (hit) fail();
  };
  const renameFaulty: typeof real.rename = async (from, to) => {
    const hit = fault.armed && isSettings(to);
    await real.rename(from, to);
    if (hit) fail();
  };
  return { ...real, writeFile: writeFileFaulty, rename: renameFaulty };
});

const SETTINGS_REL = '.claude/settings.local.json';
const cleanup: string[] = [];
afterEach(async () => {
  fault.armed = false;
  fault.hit = false;
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(options?: SetupOptions): Promise<ProjectSetup> {
  const s = await setupProject('bare', options);
  cleanup.push(s.root);
  return s;
}
const noGit = (rel: string): boolean => rel.split('/').includes('.git');
const settingsPath = (dir: string): string => path.join(dir, '.claude', 'settings.local.json');

describe('init rollback of the settings file (AC7, BR7)', () => {
  it('AC7: init created the file, then failed → file absent, project and exclude as before, git clean', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    await writeFile(excludePath, '# mine\n*.local\n');
    const before = await snapshotTree(s.root, { skip: noGit });
    fault.armed = true;
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(fault.hit, 'the settings write was attempted').toBe(true);
    expect(await exists(settingsPath(s.projectDir))).toBe(false);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
    expect(await readFile(excludePath, 'utf8')).toBe('# mine\n*.local\n');
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC7: existing file, then failed → restored byte for byte (odd formatting kept), nothing else left', async () => {
    const original = '{"env":{"A":"1"},  "permissions": {"allow": ["Bash(make:*)"]}}\r\n';
    const s = await project({ files: { [SETTINGS_REL]: original } });
    const before = await snapshotTree(s.root, { skip: noGit });
    fault.armed = true;
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(fault.hit, 'the settings write was attempted').toBe(true);
    expect((await readBytesOrNull(settingsPath(s.projectDir)))?.toString('utf8')).toBe(original);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC7: after a rolled-back run, a re-run installs and writes the rules', async () => {
    const s = await project();
    fault.armed = true;
    await initRejects(s.projectDir);
    expect(fault.hit).toBe(true);
    await initIn(s.projectDir);
    expect(await exists(settingsPath(s.projectDir))).toBe(true);
  });
});
