import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkStructure } from '../../src/core/structure.js';
import { structureFromTemplate } from '../helpers/code-project.js';
import { git, gitCommitAll, gitInit } from '../helpers/git.js';
import { makeTempDir, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';

// BR6 / AC5 default file set: new files = untracked + added in git.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function gitProject(): Promise<{ dir: string; write(rel: string, text?: string): Promise<void> }> {
  const root = await makeTempDir('mk-check-');
  cleanup.push(root);
  const dir = path.join(root, 'project');
  const write = (rel: string, text = 'export const x = 1;\n') => writeText(path.join(dir, ...rel.split('/')), text);
  await write('package.json', '{ "name": "p", "private": true }\n');
  await write('src/legacy/old.ts'); // committed, in no structure row: not new, so not checked
  await gitInit(dir);
  await gitCommitAll(dir, 'base');
  // .maestrokit/ is hidden from git in real installs (D222)
  await writeText(path.join(dir, '.git', 'info', 'exclude'), '.maestrokit/\n');
  const template = await readFile(path.join(REPO_ROOT, 'shared', 'mk-plan', 'references', 'structure-expo.md'), 'utf8');
  await write('.maestrokit/knowledge/structure.md', structureFromTemplate(template));
  return { dir, write };
}

describe('checkStructure — new files from git (BR6, AC5)', () => {
  it('AC5: untracked cart-screen passes, src/random/x.ts is reported, src/x.test.ts is not checked', async () => {
    const p = await gitProject();
    await p.write('src/features/cart/screens/cart-screen.tsx');
    await p.write('src/random/x.ts');
    await p.write('src/x.test.ts');
    const r = await checkStructure({ cwd: p.dir });
    expect(r.found).toBe(true);
    expect([...r.checked].sort()).toEqual(['src/features/cart/screens/cart-screen.tsx', 'src/random/x.ts']);
    expect(r.misses).toEqual(['src/random/x.ts']);
  });

  it('AC5 (BR6): a staged (added) file is checked too', async () => {
    const p = await gitProject();
    await p.write('src/other/y.ts');
    await git(p.dir, ['add', 'src/other/y.ts']);
    const r = await checkStructure({ cwd: p.dir });
    expect(r.misses).toEqual(['src/other/y.ts']);
  });

  it('AC5 (BR6): committed and modified files are not new → not checked', async () => {
    const p = await gitProject();
    await p.write('src/legacy/old.ts', 'export const x = 2;\n');
    const r = await checkStructure({ cwd: p.dir });
    expect(r.checked).toEqual([]);
    expect(r.misses).toEqual([]);
  });

  it('AC5 (BR6): explicit files replace the git set', async () => {
    const p = await gitProject();
    await p.write('src/random/x.ts');
    const r = await checkStructure({ cwd: p.dir, files: ['src/lib/http.ts'] });
    expect(r.checked).toEqual(['src/lib/http.ts']);
    expect(r.misses).toEqual([]);
  });
});
