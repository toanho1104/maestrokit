import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanHead } from '@maestrokit/core/git-state.js';
import { git, gitCommitAll, gitInit } from '../helpers/git.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

// script-fixes BR4 + plan: `cleanHead(cwd)` = HEAD sha when the project folder has no changes, else null. Real git on temp dirs.
const cleanup: string[] = [];
let savedCeiling: string | undefined;
beforeEach(() => {
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
});
afterEach(async () => {
  if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
  else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

/** <root>/repo with a committed src/a.ts; git never looks above <root>. */
async function repo(): Promise<{ root: string; dir: string }> {
  const root = await makeTempDir('mk-git-state-');
  cleanup.push(root);
  process.env.GIT_CEILING_DIRECTORIES = root;
  const dir = path.join(root, 'repo');
  await mkdir(path.join(dir, 'src'), { recursive: true });
  await writeFile(path.join(dir, 'src', 'a.ts'), 'a\n');
  await writeFile(path.join(dir, '.gitignore'), 'ignored.log\n');
  await gitInit(dir);
  await gitCommitAll(dir);
  return { root, dir };
}
const head = async (dir: string): Promise<string> => (await git(dir, ['rev-parse', 'HEAD'])).trim();

describe('cleanHead (script-fixes BR4, AC5)', () => {
  it('AC5: clean repo → `git rev-parse HEAD`', async () => {
    const { dir } = await repo();
    expect(await cleanHead(dir)).toBe(await head(dir));
  });

  it('AC5: a modified tracked file → null', async () => {
    const { dir } = await repo();
    await writeFile(path.join(dir, 'src', 'a.ts'), 'changed\n');
    expect(await cleanHead(dir)).toBeNull();
  });

  it('BR4: a staged, uncommitted change → null', async () => {
    const { dir } = await repo();
    await writeFile(path.join(dir, 'src', 'a.ts'), 'changed\n');
    await git(dir, ['add', '-A']);
    expect(await cleanHead(dir)).toBeNull();
  });

  it('AC5: a new untracked file → null', async () => {
    const { dir } = await repo();
    await writeFile(path.join(dir, 'src', 'new.ts'), 'n\n');
    expect(await cleanHead(dir)).toBeNull();
  });

  it('BR4: an ignored untracked file does not count → HEAD', async () => {
    const { dir } = await repo();
    await writeFile(path.join(dir, 'ignored.log'), 'x\n');
    expect(await cleanHead(dir)).toBe(await head(dir));
  });

  it('plan: files under .maestrokit/ never count (the baseline lives there) → HEAD', async () => {
    const { dir } = await repo();
    await mkdir(path.join(dir, '.maestrokit'), { recursive: true });
    await writeFile(path.join(dir, '.maestrokit', 'verify-baseline.json'), '{}\n');
    expect(await cleanHead(dir)).toBe(await head(dir));
  });

  it('plan: a change outside the project folder (monorepo) does not count → HEAD', async () => {
    const { dir } = await repo();
    await mkdir(path.join(dir, 'apps', 'mobile'), { recursive: true });
    await writeFile(path.join(dir, 'apps', 'mobile', 'package.json'), '{}\n');
    await gitCommitAll(dir, 'app');
    await writeFile(path.join(dir, 'src', 'a.ts'), 'changed outside the app\n');
    expect(await cleanHead(path.join(dir, 'apps', 'mobile'))).toBe(await head(dir));
  });

  it('plan: a change inside the project subfolder → null', async () => {
    const { dir } = await repo();
    await mkdir(path.join(dir, 'apps', 'mobile'), { recursive: true });
    await writeFile(path.join(dir, 'apps', 'mobile', 'package.json'), '{}\n');
    await gitCommitAll(dir, 'app');
    await writeFile(path.join(dir, 'apps', 'mobile', 'package.json'), '{"x":1}\n');
    expect(await cleanHead(path.join(dir, 'apps', 'mobile'))).toBeNull();
  });

  it('AC5: no git → null', async () => {
    const root = await makeTempDir('mk-git-state-');
    cleanup.push(root);
    process.env.GIT_CEILING_DIRECTORIES = root;
    const dir = path.join(root, 'plain');
    await mkdir(dir);
    expect(await cleanHead(dir)).toBeNull();
  });

  it('plan: a repo with no commit yet → null', async () => {
    const root = await makeTempDir('mk-git-state-');
    cleanup.push(root);
    process.env.GIT_CEILING_DIRECTORIES = root;
    const dir = path.join(root, 'empty');
    await mkdir(dir);
    await gitInit(dir);
    expect(await cleanHead(dir)).toBeNull();
  });
});
