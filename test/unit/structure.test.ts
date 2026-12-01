import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkStructure } from '../../src/core/structure.js';
import { structureFromTemplate } from '../helpers/code-project.js';
import { makeTempDir, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';

// BR6 / AC5 with explicit files (no git): the Folder column of an Expo structure.md decides.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function expoProject(knowledgeDir = '.maestrokit/knowledge'): Promise<string> {
  const root = await makeTempDir('mk-structure-');
  cleanup.push(root);
  const dir = path.join(root, 'project');
  const template = await readFile(path.join(REPO_ROOT, 'shared', 'mk-plan', 'references', 'structure-expo.md'), 'utf8');
  await writeText(path.join(dir, ...knowledgeDir.split('/'), 'structure.md'), structureFromTemplate(template));
  return dir;
}
const check = (cwd: string, files: string[], knowledgeDir?: string) =>
  checkStructure({ cwd, files, ...(knowledgeDir === undefined ? {} : { knowledgeDir }) });

describe('checkStructure — Folder column (BR6, AC5, plan P4)', () => {
  it('AC5: src/features/cart/screens/cart-screen.tsx fits a row', async () => {
    const r = await check(await expoProject(), ['src/features/cart/screens/cart-screen.tsx']);
    expect(r.found).toBe(true);
    expect(r.checked).toEqual(['src/features/cart/screens/cart-screen.tsx']);
    expect(r.misses).toEqual([]);
  });

  it('AC5: src/random/x.ts fits no row → miss', async () => {
    const r = await check(await expoProject(), ['src/random/x.ts']);
    expect(r.checked).toEqual(['src/random/x.ts']);
    expect(r.misses).toEqual(['src/random/x.ts']);
  });

  it.each(['src/x.test.ts', 'src/features/cart/cart.test.tsx', 'src/random/__tests__/x.tsx'])('AC5: test file %s is not checked', async (file) => {
    const r = await check(await expoProject(), [file]);
    expect(r.checked).toEqual([]);
    expect(r.misses).toEqual([]);
  });

  it.each(['app.config.ts', 'eas.json', 'index.js'])('AC5 (BR6): root file %s is not checked', async (file) => {
    const r = await check(await expoProject(), [file]);
    expect(r.checked).toEqual([]);
    expect(r.misses).toEqual([]);
  });

  it('AC5 (BR6): a row covers its subfolders (src/components/forms/input.tsx)', async () => {
    const r = await check(await expoProject(), ['src/components/forms/input.tsx']);
    expect(r.misses).toEqual([]);
  });

  it('AC5 (BR6): <feature> is exactly one segment (src/features/a/b/screens/x.tsx misses)', async () => {
    const r = await check(await expoProject(), ['src/features/a/b/screens/x.tsx']);
    expect(r.misses).toEqual(['src/features/a/b/screens/x.tsx']);
  });

  it('AC5 (BR6): a folder only part of a row path does not fit (src/features/cart/random/x.ts)', async () => {
    const r = await check(await expoProject(), ['src/features/cart/random/x.ts']);
    expect(r.misses).toEqual(['src/features/cart/random/x.ts']);
  });

  it('AC5 (BR6): folder prefix is matched by segment, not by text (src/libx/a.ts misses)', async () => {
    const r = await check(await expoProject(), ['src/libx/a.ts']);
    expect(r.misses).toEqual(['src/libx/a.ts']);
  });

  it('AC5: several files → only the misses are reported, in the given order', async () => {
    const files = ['src/lib/http.ts', 'src/random/x.ts', 'src/hooks/use-theme.ts', 'src/x.test.ts', 'src/other/y.tsx', 'src/app/(tabs)/index.tsx'];
    const r = await check(await expoProject(), files);
    expect(r.checked).toEqual(['src/lib/http.ts', 'src/random/x.ts', 'src/hooks/use-theme.ts', 'src/other/y.tsx', 'src/app/(tabs)/index.tsx']);
    expect(r.misses).toEqual(['src/random/x.ts', 'src/other/y.tsx']);
  });

  it('AC5 (BR6): no structure.md → found false, nothing reported', async () => {
    const root = await makeTempDir('mk-structure-');
    cleanup.push(root);
    const r = await check(root, ['src/random/x.ts']);
    expect(r.found).toBe(false);
    expect(r.misses).toEqual([]);
  });

  it('AC5 (BR9): knowledgeDir picks the folder of structure.md', async () => {
    const dir = await expoProject('docs/dev/knowledge');
    const r = await check(dir, ['src/random/x.ts'], 'docs/dev/knowledge');
    expect(r.found).toBe(true);
    expect(r.misses).toEqual(['src/random/x.ts']);
  });
});

// Step 5: Folder-column entries that name a file or a file pattern.
describe('checkStructure — file entries in the Folder column (BR6, plan P4)', () => {
  async function projectWith(rows: string[]): Promise<string> {
    const root = await makeTempDir('mk-structure-');
    cleanup.push(root);
    const dir = path.join(root, 'project');
    await writeText(path.join(dir, '.maestrokit', 'knowledge', 'structure.md'), ['| Kind of file | Folder | Naming |', '|---|---|---|', ...rows, ''].join('\n'));
    return dir;
  }

  it('BR6 (status.md step 4): `<x>` may be part of a segment — `src/commands/<command>.ts` fits src/commands/map.ts', async () => {
    const dir = await projectWith(['| one CLI command | `src/commands/<command>.ts` | — |']);
    const r = await check(dir, ['src/commands/map.ts', 'src/other/map.ts']);
    expect(r.misses).toEqual(['src/other/map.ts']);
  });

  it('BR6 (status.md step 4): `src/core/schemas/<file>.ts` fits src/core/schemas/stack.ts', async () => {
    const dir = await projectWith(['| schemas | `src/core/schemas/<file>.ts` | — |']);
    const r = await check(dir, ['src/core/schemas/stack.ts']);
    expect(r.misses).toEqual([]);
  });

  // Gate ① Q2: folders only, no file-name rules. The Expo template places api.ts and schema.ts in the feature folder.
  it.each(['src/features/cart/api.ts', 'src/features/cart/schema.ts', 'src/features/cart/store.ts'])(
    'AC5 (BR6, Q2): Expo template — %s sits in the feature folder its row names → fits',
    async (file) => {
      const r = await check(await expoProject(), [file]);
      expect(r.misses).toEqual([]);
    },
  );
});
