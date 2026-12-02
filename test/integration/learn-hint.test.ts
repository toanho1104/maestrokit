// /mk-learn (AC6, BR6): `countSourceFiles` and the init hint line for a project that already has code.
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { countSourceFiles } from '../../src/core/code-map.js';
import { setupCodeProject } from '../helpers/code-project.js';
import { initIn, setupProject, type ProjectSetup } from '../helpers/project.js';
import { exists, makeTempDir, readJson, removeDir, type FixtureName } from '../helpers/temp.js';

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
  for (const d of cleanup.splice(0)) await removeDir(d);
});

const DONE_LINE = 'Done. Type `/mk-feat <description>` to start.';
const LEARN_HINT_LINE = 'Existing code? Type `/mk-learn` to build the knowledge tree now (optional).';
const tail = (text: string, n: number): string[] => text.replace(/\r\n/g, '\n').trimEnd().split('\n').slice(-n);

/** `count` files `<dir>/f<i>.ts`, each with one export. */
function sources(dir: string, count: number): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < count; i++) files[`${dir}/f${String(i)}.ts`] = `export const f${String(i)} = ${String(i)};\n`;
  return files;
}
async function project(fixture: FixtureName, files: Record<string, string> = {}): Promise<ProjectSetup> {
  const s = await setupProject(fixture, { files });
  cleanup.push(s.root);
  return s;
}

describe('countSourceFiles (AC6)', () => {
  it('AC6: counts the source files with the default globs and the map ignores (node_modules, ios, android, dist, build)', async () => {
    const p = await setupCodeProject();
    cleanup.push(p.root);
    for (const rel of ['node_modules/pkg/index.js', 'ios/Pods/x.js', 'android/app/y.js', 'dist/out.js', 'build/b.js', 'src/data.json']) {
      await p.write(rel, 'export const x = 1;\n');
    }
    expect(await countSourceFiles(p.dir)).toBe(14); // CODE_FIXTURE_SOURCES
  });

  it('AC6: uses `.maestrokit/stack.yaml` source_globs when present; an empty folder → 0', async () => {
    const p = await setupCodeProject();
    cleanup.push(p.root);
    await p.write('.maestrokit/stack.yaml', 'source_globs: ["src/**/*.{ts,tsx,js,jsx}"]\n');
    expect(await countSourceFiles(p.dir)).toBe(12); // app.config.ts and babel.config.js are outside src/
    const empty = await makeTempDir('mk-empty-');
    cleanup.push(empty);
    expect(await countSourceFiles(empty)).toBe(0);
  });
});

describe('init hint for /mk-learn (AC6, BR6)', () => {
  it('AC6: RN project with 20 source files → the hint line comes right after the Done line, last', async () => {
    // bare already has src/screens/HomeScreen.tsx in the RN source_globs; 19 more → 20
    const s = await project('bare', sources('src/features', 19));
    const { out } = await initIn(s.projectDir);
    expect(tail(out.stdout(), 2)).toEqual([DONE_LINE, LEARN_HINT_LINE]);
  });

  it('AC6: 19 source files (below the threshold of 20) → no hint, the Done line is last', async () => {
    const s = await project('bare', sources('src/features', 18));
    const { out } = await initIn(s.projectDir);
    expect(tail(out.stdout(), 1)).toEqual([DONE_LINE]);
    expect(out.stdout()).not.toContain('/mk-learn');
  });

  it('AC6: files outside the stack source_globs do not count (30 files under scripts/ → no hint)', async () => {
    const s = await project('bare', sources('scripts', 30));
    const { out } = await initIn(s.projectDir);
    expect(out.stdout()).not.toContain('/mk-learn');
  });

  it('AC6 (plan Risks): fresh templates (fixtures bare, expo) get no hint — the Done line stays last', async () => {
    for (const f of ['bare', 'expo'] as const) {
      const s = await project(f);
      const { out } = await initIn(s.projectDir);
      expect(tail(out.stdout(), 1), f).toEqual([DONE_LINE]);
      expect(out.stdout(), f).not.toContain('/mk-learn');
    }
  });
});

describe('init installs /mk-learn (AC7)', () => {
  it('AC7: init writes .claude/commands/mk-learn.md and records it in install.json', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    expect(await exists(path.join(s.projectDir, '.claude', 'commands', 'mk-learn.md'))).toBe(true);
    const record = await readJson<{ files: Array<{ path: string }> }>(path.join(s.projectDir, '.maestrokit', 'install.json'));
    expect(record.files.map((f) => f.path)).toContain('.claude/commands/mk-learn.md');
  });
});
