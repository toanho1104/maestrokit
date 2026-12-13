// Engine fixes: the code map ignores build folders at every package root, folder md names never collide,
// lookup reads the areas folder, and stale shows a file that a listed file imports and no note lists (AC9–AC12).
import { mkdir, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { lookupCommand } from '@maestrokit/core/commands/lookup.js';
import { whereCommand } from '@maestrokit/core/commands/where.js';
import { buildMap } from '@maestrokit/core/code-map.js';
import { runStale } from '@maestrokit/core/knowledge.js';
import { createTestIo } from '../helpers/io.js';
import { testPackageInfo } from '../helpers/project.js';
import { makeTempDir, removeDir, writeText } from '../helpers/temp.js';
import { setupKnowledgeProject, type KnowledgeProject } from '../helpers/knowledge-project.js';
import { maestrokit } from '../../src/edition.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function project(files: Record<string, string>): Promise<{ dir: string; abs(rel: string): string }> {
  const root = await makeTempDir('mk-roots-');
  cleanup.push(root);
  const dir = path.join(root, 'project');
  await mkdir(dir, { recursive: true });
  const abs = (rel: string): string => path.join(dir, ...rel.split('/'));
  for (const [rel, text] of Object.entries(files)) await writeText(abs(rel), text);
  return { dir, abs };
}
const mapped = async (dir: string): Promise<string[]> => (await buildMap({ name: maestrokit.name, cwd: dir })).map.files.map((f) => f.path);
const X = 'export const x = 1;\n';
const PKG = '{ "name": "app", "private": true }\n';

describe('AC9: build folders next to a manifest, at any depth', () => {
  it('AC9: ios, android, dist and build next to a nested package.json are not mapped; its src is', async () => {
    const p = await project({
      'package.json': PKG,
      'src/a.ts': X,
      'packages/app/package.json': PKG,
      'packages/app/src/b.ts': X,
      'packages/app/ios/n1.ts': X,
      'packages/app/android/n2.ts': X,
      'packages/app/dist/n3.ts': X,
      'packages/app/build/n4.ts': X,
    });
    expect(await mapped(p.dir)).toEqual(['packages/app/src/b.ts', 'src/a.ts']);
  });

  it('AC9: the same next to a pubspec.yaml', async () => {
    const p = await project({
      'package.json': PKG,
      'src/a.ts': X,
      'tools/pubspec.yaml': 'name: tools\n',
      'tools/lib/t.ts': X,
      'tools/build/gen.ts': X,
      'tools/ios/native.ts': X,
    });
    expect(await mapped(p.dir)).toEqual(['src/a.ts', 'tools/lib/t.ts']);
  });

  it('AC9: node_modules anywhere is ignored', async () => {
    const p = await project({ 'package.json': PKG, 'src/a.ts': X, 'packages/app/node_modules/dep/index.ts': X, 'node_modules/dep/index.ts': X });
    expect(await mapped(p.dir)).toEqual(['src/a.ts']);
  });

  it('AC9: a source folder with such a name that sits next to no manifest is still mapped', async () => {
    const p = await project({
      'package.json': PKG,
      'src/platform/ios/handler.ts': X,
      'src/build/steps.ts': X,
      'src/android/bridge.ts': X,
    });
    expect(await mapped(p.dir)).toEqual(['src/android/bridge.ts', 'src/build/steps.ts', 'src/platform/ios/handler.ts']);
  });

  it('AC9: the root keeps its old behaviour (root ios, android, dist and build ignored)', async () => {
    const p = await project({ 'package.json': PKG, 'src/a.ts': X, 'ios/n1.ts': X, 'android/n2.ts': X, 'dist/n3.ts': X, 'build/n4.ts': X });
    expect(await mapped(p.dir)).toEqual(['src/a.ts']);
  });
});

describe('AC10: folder md names never collide', () => {
  const dir = (p: { dir: string }): string => path.join(p.dir, '.maestrokit', 'knowledge', 'code-map');
  /** md file name → its `# <folder>` heading */
  async function headings(p: { dir: string }): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const n of (await readdir(dir(p))).filter((x) => x.endsWith('.md'))) {
      out.set(n, /^# (.+)$/m.exec(await readFile(path.join(dir(p), n), 'utf8'))?.[1] ?? '');
    }
    return out;
  }
  const COLLIDING = { 'package.json': PKG, 'src/user-profile/a.ts': 'export const a = 1;\n', 'src/user/profile/b.ts': 'export const b = 2;\n' };

  it('AC10: src/user-profile and src/user/profile get two different md files, each with its own file', async () => {
    const p = await project(COLLIDING);
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const h = await headings(p);
    expect([...h.values()].sort()).toEqual(['src/user-profile', 'src/user/profile']);
    for (const [name, folder] of h) {
      const text = await readFile(path.join(dir(p), name), 'utf8');
      const own = folder === 'src/user-profile' ? 'src/user-profile/a.ts' : 'src/user/profile/b.ts';
      const other = folder === 'src/user-profile' ? 'src/user/profile/b.ts' : 'src/user-profile/a.ts';
      expect(text, name).toContain(`## ${own}`);
      expect(text, name).not.toContain(other);
    }
  });

  it('AC10: names of folders without a dash stay as they are', async () => {
    const p = await project({ 'package.json': PKG, 'app.config.ts': X, 'src/a.ts': X, 'src/core/code/r.ts': X, 'src/lib/api.ts': X });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect([...(await headings(p)).keys()].sort()).toEqual(['root.md', 'src-core-code.md', 'src-lib.md', 'src.md']);
  });

  it('AC10: a generated md of the old scheme that is no longer written is removed; a file the tool did not write stays', async () => {
    const p = await project({ 'package.json': PKG, 'src/my-feature/a.ts': X, 'src/b.ts': X });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const header = '<!-- generated by maestrokit map; do not edit -->';
    await writeText(path.join(dir(p), 'src-my-feature.md'), `${header}\n# src/my-feature\n`); // old name of the dashed folder
    await writeText(path.join(dir(p), 'my-own-notes.md'), '# mine\n');
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const h = await headings(p);
    const generated = [...h].filter(([n]) => n !== 'my-own-notes.md');
    expect(generated.map(([, f]) => f).sort(), 'one generated md per folder').toEqual(['src', 'src/my-feature']);
    expect(h.get('my-own-notes.md')).toBe('mine');
  });

  it('AC10: `where` finds both exports of the colliding folders', async () => {
    const p = await project(COLLIDING);
    const out = createTestIo(p.dir);
    for (const [name, file] of [['a', 'src/user-profile/a.ts'], ['b', 'src/user/profile/b.ts']] as const) {
      const o = createTestIo(p.dir);
      expect(await whereCommand({ cwd: p.dir, io: o.io, pkg: await testPackageInfo(), name, json: false })).toBe(0);
      expect(o.stdout()).toContain(`defined: ${file}`);
    }
    expect(out.stderr()).toBe('');
  });
});

describe('AC11: lookup reads knowledge/areas', () => {
  const KNOW = '.maestrokit/knowledge';
  async function lookup(dir: string, words: string[]): Promise<{ sources: { name: string; hits: { file: string }[] }[] }> {
    const out = createTestIo(dir);
    expect(await lookupCommand({ cwd: dir, io: out.io, words, json: true })).toBe(0);
    return JSON.parse(out.stdout()) as { sources: { name: string; hits: { file: string }[] }[] };
  }
  const knowledgeFiles = (r: { sources: { name: string; hits: { file: string }[] }[] }): string[] => r.sources.find((s) => s.name === 'knowledge')?.hits.map((h) => h.file) ?? [];

  it('AC11: a hit in an area file shows the area file path', async () => {
    const p = await project({
      [`${KNOW}/index.md`]: '# Index\nmodules\n',
      [`${KNOW}/areas/payments.md`]: '# Payments\nThe zebrafish ledger settles invoices.\n',
    });
    expect(knowledgeFiles(await lookup(p.dir, ['zebrafish']))).toContain(`${KNOW}/areas/payments.md`);
  });

  it('AC11: modules and the index are still searched', async () => {
    const p = await project({
      [`${KNOW}/index.md`]: '# Index\nquokka entry point\n',
      [`${KNOW}/modules/core.md`]: '# core\nquokka helper\n',
      [`${KNOW}/areas/x.md`]: '# x\nquokka area\n',
    });
    const files = knowledgeFiles(await lookup(p.dir, ['quokka']));
    expect(files).toEqual(expect.arrayContaining([`${KNOW}/index.md`, `${KNOW}/modules/core.md`, `${KNOW}/areas/x.md`]));
  });

  it('AC11: no areas folder → lookup works as before', async () => {
    const p = await project({ [`${KNOW}/index.md`]: '# Index\nokapi entry\n' });
    expect(knowledgeFiles(await lookup(p.dir, ['okapi']))).toEqual([`${KNOW}/index.md`]);
  });
});

describe('AC12: a file a listed file imports and no note lists', () => {
  async function kp(files: Record<string, string>): Promise<KnowledgeProject> {
    const p = await setupKnowledgeProject(files);
    cleanup.push(p.root);
    return p;
  }
  const run = (p: KnowledgeProject): ReturnType<typeof runStale> => runStale({ name: maestrokit.name, cwd: p.dir });
  const shown = (r: Awaited<ReturnType<typeof runStale>>, listed: string, dep: string): boolean =>
    r.modules.some((m) => m.depChanged.includes(listed) || m.new.includes(dep) || m.changed.includes(dep));

  it('AC12: the imported file sits in another folder than every listed file and changes → shown (DEP-CHANGED or NEW)', async () => {
    const p = await kp({ 'src/features/a.ts': "import { dep } from '../lib/dep';\nexport const a = dep;\n", 'src/lib/dep.ts': 'export const dep = 1;\n' });
    await p.note('features', ['src/features/a.ts']);
    await p.write('src/lib/dep.ts', 'export const dep = 2;\n');
    const r = await run(p);
    expect(r.fresh).toBe(false);
    expect(shown(r, 'src/features/a.ts', 'src/lib/dep.ts'), JSON.stringify(r.modules)).toBe(true);
  });

  it('AC12: the imported file sits in the same folder as a listed file → shown (already so today)', async () => {
    const p = await kp({ 'src/a.ts': "import { dep } from './dep';\nexport const a = dep;\n", 'src/dep.ts': 'export const dep = 1;\n' });
    await p.note('core', ['src/a.ts']);
    await p.write('src/dep.ts', 'export const dep = 2;\n');
    const r = await run(p);
    expect(r.fresh).toBe(false);
    expect(shown(r, 'src/a.ts', 'src/dep.ts'), JSON.stringify(r.modules)).toBe(true);
  });

  it('AC12: when a note lists the imported file, nothing extra is reported (no regression)', async () => {
    const p = await kp({ 'src/features/a.ts': "import { dep } from '../lib/dep';\nexport const a = dep;\n", 'src/lib/dep.ts': 'export const dep = 1;\n' });
    await p.note('features', ['src/features/a.ts']);
    await p.note('lib', ['src/lib/dep.ts']);
    const r = await run(p);
    expect(r.fresh).toBe(true);
  });
});
