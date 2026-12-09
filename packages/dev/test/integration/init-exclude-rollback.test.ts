import type * as FsPromises from 'node:fs/promises';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { initIn, initRejects, setupProject, type ProjectSetup } from '../helpers/project.js';
import { FLUTTER_APP_PUBSPEC } from '../helpers/pubspec.js';
import { exists, listTree, removeDir, snapshotTree } from '../helpers/temp.js';

// TV-04: a fresh file in a folder init just created cannot be made unwritable by real means
// (tests may run as root), so the first write to an `info/exclude` file is failed on purpose.
// Everything else is real fs and git; the failure is armed per test and fires once.
const fault = vi.hoisted(() => ({ armed: false }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  const isExclude = (file: unknown): boolean =>
    typeof file === 'string' && file.split(/[\\/]/).slice(-2).join('/') === 'info/exclude';
  const writeFileFaulty: typeof real.writeFile = async (file, ...rest) => {
    if (fault.armed && isExclude(file)) {
      fault.armed = false;
      throw Object.assign(new Error('EIO: injected exclude write failure'), { code: 'EIO' });
    }
    return real.writeFile(file, ...rest);
  };
  return { ...real, writeFile: writeFileFaulty };
});

const cleanup: string[] = [];
afterEach(async () => {
  fault.armed = false;
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(): Promise<ProjectSetup> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  return s;
}
const noGit = (rel: string): boolean => rel.split('/').includes('.git');

describe('init rollback of the exclude folder (BR2)', () => {
  it('AC3: repo without .git/info/, the exclude write fails → .git/info/ does not exist afterwards', async () => {
    const s = await project();
    const info = path.join(s.repoDir, '.git', 'info');
    await rm(info, { recursive: true, force: true });
    const before = await snapshotTree(s.root, { skip: noGit });
    fault.armed = true;
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(fault.armed, 'the exclude write was attempted').toBe(false);
    expect(await exists(info)).toBe(false);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC3: an existing .git/info/ is kept with its files when the exclude write fails (only folders this run created go)', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const info = path.dirname(excludePath);
    await writeFile(excludePath, '# mine\n*.local\n');
    await writeFile(path.join(info, 'attributes'), '* text=auto\n');
    const infoBefore = await listTree(info);
    fault.armed = true;
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(fault.armed, 'the exclude write was attempted').toBe(false);
    expect(await listTree(info)).toEqual(infoBefore);
    expect(await readFile(excludePath, 'utf8')).toBe('# mine\n*.local\n');
  });
});

// Flutter init (BR3): the same rollback for a Flutter project.
describe('init rollback in a Flutter project (BR3)', () => {
  it('AC9: the exclude write fails after the Flutter project files were placed → no new file left, exclude restored; re-run installs', async () => {
    const s = await setupProject('no-manifest', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC } });
    cleanup.push(s.root);
    const excludePath = await gitExcludePath(s.projectDir);
    await writeFile(excludePath, '# mine\n*.local\n');
    const before = await snapshotTree(s.root, { skip: noGit });
    fault.armed = true;
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(fault.armed, 'the exclude write was attempted').toBe(false);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
    expect(await readFile(excludePath, 'utf8')).toBe('# mine\n*.local\n');
    expect(await exists(path.join(s.projectDir, '.claude'))).toBe(false);
    expect(await gitStatus(s.repoDir)).toEqual([]);
    await initIn(s.projectDir);
    // Changed for git-required init (BR2): the re-run installs the flow files and no stack skill (no Flutter profile).
    expect(await exists(path.join(s.projectDir, '.claude', 'commands', 'mk-feat.md'))).toBe(true);
    expect(await exists(path.join(s.projectDir, '.claude', 'skills'))).toBe(false);
  });
});
