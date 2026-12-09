import { afterEach, describe, expect, it } from 'vitest';
import { runStale } from '@maestrokit/core/knowledge.js';
import { byModule, setupKnowledgeProject, type KnowledgeProject } from '../helpers/knowledge-project.js';
import { removeDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// script-fixes BR1–BR3: `runStale({ modules })` reports only the named notes, but still checks every note.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(files: Record<string, string>): Promise<KnowledgeProject> {
  const p = await setupKnowledgeProject(files);
  cleanup.push(p.root);
  return p;
}
const ABC = { 'a/one.ts': 'a\n', 'b/one.ts': 'b\n', 'c/one.ts': 'c\n' };
/** notes a, b, c — each over its own folder, each with a CHANGED file */
async function threeStale(): Promise<KnowledgeProject> {
  const p = await project(ABC);
  for (const m of ['a', 'b', 'c']) await p.note(m, [`${m}/one.ts`]);
  for (const m of ['a', 'b', 'c']) await p.write(`${m}/one.ts`, `${m} changed\n`);
  return p;
}
const names = (r: { modules: { module: string }[] }): string[] => r.modules.map((m) => m.module.replace(/\.md$/, ''));

describe('runStale — named modules (script-fixes BR1, AC1)', () => {
  it('AC1: modules [b, a] → only b then a, in the order given', async () => {
    const p = await threeStale();
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, modules: ['b', 'a'] });
    expect(names(r)).toEqual(['b', 'a']);
    expect(byModule(r.modules, 'b')?.changed).toEqual(['b/one.ts']);
    expect(byModule(r.modules, 'a')?.changed).toEqual(['a/one.ts']);
    expect(r.unknown).toEqual([]);
  });

  it('AC1: modules [a, a] → a once', async () => {
    const p = await threeStale();
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, modules: ['a', 'a'] });
    expect(names(r)).toEqual(['a']);
  });

  it('BR1: no modules → every note, by name (today\'s behavior), unknown []', async () => {
    const p = await threeStale();
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(names(r)).toEqual(['a', 'b', 'c']);
    expect(r.unknown).toEqual([]);
  });

  it('BR1: an empty modules list behaves like no names', async () => {
    const p = await threeStale();
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, modules: [] });
    expect(names(r)).toEqual(['a', 'b', 'c']);
  });
});

describe('runStale — DEP-CHANGED across notes with names (script-fixes BR1, AC2)', () => {
  const SRC = { 'src/x.ts': "import { y } from './y';\nexport const x = y;\n", 'src/y.ts': 'export const y = 1;\n' };

  it('AC2: src/x.ts (note a) imports src/y.ts (note b); y changed → stale [a] shows DEP-CHANGED src/x.ts', async () => {
    const p = await project(SRC);
    await p.note('a', ['src/x.ts']);
    await p.note('b', ['src/y.ts']);
    await p.write('src/y.ts', 'export const y = 2;\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, modules: ['a'] });
    expect(names(r)).toEqual(['a']);
    expect(byModule(r.modules, 'a')).toMatchObject({ changed: [], missing: [], depChanged: ['src/x.ts'] });
  });
});

describe('runStale — NEW goes to the first named module (script-fixes BR2, AC3)', () => {
  const SRC = { 'src/a.ts': 'a\n', 'src/b.ts': 'b\n' };

  it('AC3: notes a and b both cover src/; new src/new.ts → stale [b] puts it under b', async () => {
    const p = await project(SRC);
    await p.note('a', ['src/a.ts']);
    await p.note('b', ['src/b.ts']);
    await p.write('src/new.ts', 'n\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, modules: ['b'] });
    expect(byModule(r.modules, 'b')?.new).toEqual(['src/new.ts']);
  });

  it('BR2: stale [b, a] → NEW under b only', async () => {
    const p = await project(SRC);
    await p.note('a', ['src/a.ts']);
    await p.note('b', ['src/b.ts']);
    await p.write('src/new.ts', 'n\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, modules: ['b', 'a'] });
    expect(byModule(r.modules, 'b')?.new).toEqual(['src/new.ts']);
    expect(byModule(r.modules, 'a')?.new).toEqual([]);
  });

  it('BR2: without names NEW stays under the first module by name (unchanged)', async () => {
    const p = await project(SRC);
    await p.note('a', ['src/a.ts']);
    await p.note('b', ['src/b.ts']);
    await p.write('src/new.ts', 'n\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'a')?.new).toEqual(['src/new.ts']);
    expect(byModule(r.modules, 'b')?.new).toEqual([]);
  });
});

describe('runStale — unknown names (script-fixes BR3, AC4)', () => {
  it('AC4: unknown names are returned in input order, once each', async () => {
    const p = await threeStale();
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, modules: ['nope', 'a', 'zz', 'nope'] });
    expect(r.unknown).toEqual(['nope', 'zz']);
  });

  it('AC4: no knowledge tree + names → found false, no throw', async () => {
    const p = await project(ABC);
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, modules: ['a'] });
    expect(r.found).toBe(false);
    expect(r.modules).toEqual([]);
  });
});
