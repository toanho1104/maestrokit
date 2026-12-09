import type * as FsPromises from 'node:fs/promises';
import { readdir } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { removeDir } from '../helpers/temp.js';
import { fakeStack } from '../helpers/steps.js';
import { addSkills, initWith, makeContent, projectState, skillMd, uninstallIn, uninstallRejects, updateIn, updateRejects } from '../helpers/update.js';

// update / uninstall BR9 / AC10: a failure in the middle of update or uninstall restores the
// previous state. TV-04: a write cannot be made to fail by real means (tests may run as root), so the first
// fs write/move/delete that touches a path with the armed segment fails once. Everything else is real fs and git.
const fault = vi.hoisted(() => ({ segment: null as string | null }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  const hits = (args: readonly unknown[]): boolean =>
    fault.segment !== null && args.some((a) => (typeof a === 'string' || a instanceof URL) && String(a).split(/[\\/]/).includes(fault.segment!));
  const wrap = <K extends 'writeFile' | 'copyFile' | 'cp' | 'rename' | 'rm' | 'rmdir' | 'unlink' | 'link' | 'symlink' | 'appendFile'>(name: K) =>
    (async (...args: unknown[]) => {
      if (hits(args)) {
        fault.segment = null;
        throw Object.assign(new Error(`EIO: injected ${name} failure`), { code: 'EIO' });
      }
      return (real[name] as (...a: unknown[]) => Promise<unknown>)(...args);
    }) as (typeof real)[K];
  return {
    ...real,
    writeFile: wrap('writeFile'),
    copyFile: wrap('copyFile'),
    cp: wrap('cp'),
    rename: wrap('rename'),
    rm: wrap('rm'),
    rmdir: wrap('rmdir'),
    unlink: wrap('unlink'),
    link: wrap('link'),
    symlink: wrap('symlink'),
    appendFile: wrap('appendFile'),
  };
});

const cleanup: string[] = [];
afterEach(async () => {
  fault.segment = null;
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function content(files: Record<string, string>): Promise<string> {
  const root = await makeContent(files);
  cleanup.push(root);
  return root;
}

// Changed for step skills out (BR1): shared/ skills are step files under .maestrokit/ now, which uninstall removes with the
// folder; the skills here are (fake) stack skills so they stay `.claude/skills/<name>/` folders.
const V1: Record<string, string> = {
  'commands/mk-a.md': '# a v1\n',
  'agents/x/mk-x.md': '# x v1\n',
  ...fakeStack({
    'alpha/SKILL.md': skillMd('alpha', 'v1\n'),
    'beta/SKILL.md': skillMd('beta', 'v1\n'),
    'zz-boom/SKILL.md': skillMd('zz-boom', 'v1\n'),
  }),
};
/** Every file changed, beta dropped, a new skill `zz-new` and a new `zz-boom/extra.md`. */
const V2: Record<string, string> = {
  'commands/mk-a.md': '# a v2\n',
  'agents/x/mk-x.md': '# x v2\n',
  ...fakeStack({
    'alpha/SKILL.md': skillMd('alpha', 'v2\n'),
    'zz-boom/SKILL.md': skillMd('zz-boom', 'v2\n'),
    'zz-boom/extra.md': 'extra v2\n',
    'zz-new/SKILL.md': skillMd('zz-new', 'v2\n'),
  }),
};

async function installedV1(): Promise<ProjectSetup> {
  const s = await setupProject('node-only');
  cleanup.push(s.root);
  const contentRoot = await content(V1);
  await initWith(s.projectDir, { contentRoot, version: '0.1.0' });
  // Changed for git-required init (BR2): no stack profile installs the fake skills at init; they are added as `skills add` does.
  await addSkills(s.projectDir, ['alpha', 'beta', 'zz-boom'], { contentRoot, version: '0.1.0' });
  return s;
}
const backupsLeft = async (dir: string): Promise<string[]> => (await readdir(dir)).filter((n) => n.startsWith('.maestrokit-backup'));

describe('update all-or-nothing (BR9, AC10)', () => {
  it.each([
    ['a skill file late in the update (zz-boom)', 'zz-boom'],
    ['the install record', 'install.json'],
  ])('AC10: failure on %s → WRITE_FAILED, tree, record and exclude as before, no backup left; re-run succeeds', async (_label, segment) => {
    const s = await installedV1();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const v2 = await content(V2);
    fault.segment = segment;
    const { error } = await updateRejects(s.projectDir, { contentRoot: v2, version: '0.2.0' });
    expect(fault.segment, `a write touching ${segment} was attempted`).toBe(null);
    expect(error).toBeInstanceOf(MaestroError);
    expect((error as MaestroError).code).toBe('WRITE_FAILED');
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await backupsLeft(s.projectDir)).toEqual([]);
    expect(await gitStatus(s.repoDir)).toEqual([]);
    const { result } = await updateIn(s.projectDir, { contentRoot: v2, version: '0.2.0' });
    expect(result.to).toBe('0.2.0');
  });
});

describe('uninstall all-or-nothing (BR9, AC10)', () => {
  it.each([
    ['a skill folder (zz-boom)', 'zz-boom'],
    ['the .maestrokit folder', '.maestrokit'],
  ])('AC10: failure on %s → WRITE_FAILED, tree, settings and exclude as before, no backup left; re-run succeeds', async (_label, segment) => {
    const s = await installedV1();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    fault.segment = segment;
    const { error } = await uninstallRejects(s.projectDir, { yes: true });
    expect(fault.segment, `a change touching ${segment} was attempted`).toBe(null);
    expect(error).toBeInstanceOf(MaestroError);
    expect((error as MaestroError).code).toBe('WRITE_FAILED');
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await backupsLeft(s.projectDir)).toEqual([]);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await backupsLeft(s.projectDir)).toEqual([]);
  });
});
