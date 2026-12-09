import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runStale } from '@maestrokit/core/knowledge.js';
import { byModule, noteText, setupKnowledgeProject, type KnowledgeProject } from '../helpers/knowledge-project.js';
import { removeDir, writeText } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(files: Record<string, string>): Promise<KnowledgeProject> {
  const p = await setupKnowledgeProject(files);
  cleanup.push(p.root);
  return p;
}
const SRC = { 'src/a.ts': 'export const a = 1;\n', 'src/b.ts': 'export const b = 2;\n', 'lib/x.ts': 'x\n' };
const empty = { changed: [], missing: [], new: [] };

describe('runStale — fresh (BR4, AC5)', () => {
  it('AC5: notes whose shas match the files → fresh, found, counts notes, no git needed', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.note('lib', ['lib/x.ts']);
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.found).toBe(true);
    expect(r.notes).toBe(2);
    expect(r.fresh).toBe(true);
    for (const m of r.modules) expect(m).toMatchObject(empty);
  });

  it.each([7, 12, 40])('AC5: sha prefix of %i hex matches', async (len) => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts'], { shaLength: len });
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(true);
  });

  it('AC5: --knowledge <dir> reads notes from that folder', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts'], { knowledgeDir: 'docs/dev/knowledge' });
    const r = await runStale({ name: maestrokit.name, cwd: p.dir, knowledgeDir: 'docs/dev/knowledge' });
    expect(r.found).toBe(true);
    expect(r.notes).toBe(1);
    expect(r.fresh).toBe(true);
  });
});

describe('runStale — CHANGED / MISSING / NEW (BR5, AC6)', () => {
  it('AC6: a changed file → CHANGED in its module, not fresh', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.write('src/a.ts', 'export const a = 42;\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(false);
    expect(byModule(r.modules, 'core')).toMatchObject({ changed: ['src/a.ts'], missing: [], new: [] });
  });

  it('AC6: a CRLF-only change counts as CHANGED (bytes, not text)', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.write('src/a.ts', 'export const a = 1;\r\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'core')?.changed).toEqual(['src/a.ts']);
  });

  it('AC6: a deleted file → MISSING, not CHANGED', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await rm(path.join(p.dir, 'src', 'b.ts'));
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(false);
    expect(byModule(r.modules, 'core')).toMatchObject({ changed: [], missing: ['src/b.ts'], new: [] });
  });

  it('AC6: an unlisted file next to a listed one → NEW', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.write('src/c.ts', 'export const c = 3;\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(false);
    expect(byModule(r.modules, 'core')).toMatchObject({ changed: [], missing: [], new: ['src/c.ts'] });
  });

  it('AC6: NEW is not recursive — a file in a subfolder of a covered folder is not NEW', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.note('lib', ['lib/x.ts']);
    await p.write('src/deep/d.ts', 'd\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(true);
  });

  it('AC6 (BR5): a file listed in another note is not NEW', async () => {
    const p = await project({ ...SRC, 'src/c.ts': 'c\n' });
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.note('extra', ['src/c.ts']);
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(true);
    for (const m of r.modules) expect(m.new).toEqual([]);
  });

  it('AC6: a folder no note covers is never NEW', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.write('other/z.ts', 'z\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(true);
  });

  it('AC6: only the stale module carries findings', async () => {
    const p = await project(SRC);
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.note('lib', ['lib/x.ts']);
    await p.write('lib/x.ts', 'changed\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'lib')?.changed).toEqual(['lib/x.ts']);
    const core = byModule(r.modules, 'core');
    if (core) expect(core).toMatchObject(empty);
  });

  it('AC6: no knowledge folder → found false, nothing stale', async () => {
    const p = await project(SRC);
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.found).toBe(false);
    expect(r.notes).toBe(0);
    expect(r.modules).toEqual([]);
  });

  it('AC6: a note without a Sources table is counted and fresh', async () => {
    const p = await project(SRC);
    await writeText(path.join(p.dir, '.maestrokit', 'knowledge', 'modules', 'empty.md'), noteText('empty', []).replace(/## Sources[\s\S]*/, ''));
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.found).toBe(true);
    expect(r.notes).toBe(1);
    expect(r.fresh).toBe(true);
  });
});

// code map
const TSCONFIG = '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } } }\n';
const DEP_SRC = {
  'tsconfig.json': TSCONFIG,
  'src/lib/api.ts': 'export const api = 1;\n',
  'src/lib/token.ts': "import { api } from './api';\nexport const token = api;\n",
  'src/features/auth/use-auth.ts': "import { api } from '@/lib/api';\nexport function useAuth() {\n  return api;\n}\n",
  'src/features/auth/session.ts': "import { token } from '@/lib/token';\nexport const session = token;\n",
  'src/features/auth/plain.ts': 'export const plain = 1;\n',
};

describe('runStale — DEP-CHANGED (code-map BR7, AC6)', () => {
  it('AC6: changed src/lib/api.ts (note lib) makes src/features/auth/use-auth.ts (note auth) DEP-CHANGED', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts', 'src/lib/token.ts']);
    await p.note('auth', ['src/features/auth/use-auth.ts', 'src/features/auth/session.ts', 'src/features/auth/plain.ts']);
    await p.write('src/lib/api.ts', 'export const api = 2;\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(false);
    expect(byModule(r.modules, 'lib')?.changed).toEqual(['src/lib/api.ts']);
    expect(byModule(r.modules, 'auth')?.depChanged).toEqual(['src/features/auth/use-auth.ts']);
  });

  it('AC6 (BR7): a file in the same note that imports the changed file is DEP-CHANGED too (relative import)', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts', 'src/lib/token.ts']);
    await p.note('auth', ['src/features/auth/use-auth.ts', 'src/features/auth/session.ts', 'src/features/auth/plain.ts']);
    await p.write('src/lib/api.ts', 'export const api = 2;\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'lib')?.depChanged).toEqual(['src/lib/token.ts']);
  });

  it('AC6 (BR7): only direct imports count (session.ts → token.ts → api.ts is not DEP-CHANGED)', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts', 'src/lib/token.ts']);
    await p.note('auth', ['src/features/auth/use-auth.ts', 'src/features/auth/session.ts', 'src/features/auth/plain.ts']);
    await p.write('src/lib/api.ts', 'export const api = 2;\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'auth')?.depChanged).not.toContain('src/features/auth/session.ts');
    expect(byModule(r.modules, 'auth')?.depChanged).not.toContain('src/features/auth/plain.ts');
  });

  it('AC6: a changed dependency no note lists → no DEP-CHANGED', async () => {
    const p = await project(DEP_SRC);
    await p.note('auth', ['src/features/auth/use-auth.ts', 'src/features/auth/session.ts', 'src/features/auth/plain.ts']);
    await p.write('src/lib/api.ts', 'export const api = 2;\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'auth')?.depChanged).toEqual([]);
  });

  it('AC6: nothing changed → every module has depChanged [] and the tree is fresh', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts', 'src/lib/token.ts']);
    await p.note('auth', ['src/features/auth/use-auth.ts', 'src/features/auth/session.ts', 'src/features/auth/plain.ts']);
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(true);
    for (const m of r.modules) expect(m.depChanged).toEqual([]);
  });

  // mvp-cleanup BR6 replaces code-map BR4 ("stale refreshes the map first"): only a CHANGED file builds the map.
  it('mvp-cleanup AC6: with a CHANGED file stale refreshes the map cache <knowledge>/map/files.json', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts']);
    await p.write('src/lib/api.ts', 'export const api = 2;\n');
    await runStale({ name: maestrokit.name, cwd: p.dir });
    const data = JSON.parse(await readFile(path.join(p.dir, '.maestrokit', 'knowledge', 'map', 'files.json'), 'utf8')) as { files: { path: string }[] };
    expect(data.files.map((f) => f.path)).toContain('src/features/auth/use-auth.ts');
  });
});

// MVP cleanup BR6 / AC6
describe('runStale — the map is built only when a file is CHANGED (mvp-cleanup BR6, AC6)', () => {
  const MAP_FILE = ['.maestrokit', 'knowledge', 'map', 'files.json'];

  it('AC6: no CHANGED file → map/files.json is not created', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts', 'src/lib/token.ts']);
    await p.note('auth', ['src/features/auth/use-auth.ts', 'src/features/auth/session.ts', 'src/features/auth/plain.ts']);
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(true);
    expect(await readFile(path.join(p.dir, ...MAP_FILE), 'utf8').catch(() => null)).toBeNull();
  });

  it('AC6: only MISSING and NEW findings (no CHANGED) → map/files.json is not created; depChanged []', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts', 'src/lib/token.ts']);
    await rm(path.join(p.dir, 'src', 'lib', 'token.ts'));
    await p.write('src/lib/extra.ts', "import { api } from './api';\nexport const extra = api;\n");
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'lib')).toMatchObject({ changed: [], missing: ['src/lib/token.ts'], new: ['src/lib/extra.ts'], depChanged: [] });
    expect(await readFile(path.join(p.dir, ...MAP_FILE), 'utf8').catch(() => null)).toBeNull();
  });

  it('AC6: no CHANGED file → an existing (out-of-date) map/files.json is left byte-for-byte as it was', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts', 'src/lib/token.ts']);
    const old = '{ "version": 1, "reader": "regex", "files": [] }\n';
    await writeText(path.join(p.dir, ...MAP_FILE), old);
    await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(await readFile(path.join(p.dir, ...MAP_FILE), 'utf8')).toBe(old);
  });

  it('AC6: --knowledge <dir> with no CHANGED file → <dir>/map/files.json is not created', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts'], { knowledgeDir: 'docs/dev/knowledge' });
    await runStale({ name: maestrokit.name, cwd: p.dir, knowledgeDir: 'docs/dev/knowledge' });
    expect(await readFile(path.join(p.dir, 'docs', 'dev', 'knowledge', 'map', 'files.json'), 'utf8').catch(() => null)).toBeNull();
  });

  it('AC6: with a CHANGED file DEP-CHANGED still works even when an out-of-date map exists', async () => {
    const p = await project(DEP_SRC);
    await p.note('lib', ['src/lib/api.ts', 'src/lib/token.ts']);
    await p.note('auth', ['src/features/auth/use-auth.ts', 'src/features/auth/session.ts', 'src/features/auth/plain.ts']);
    await writeText(path.join(p.dir, ...MAP_FILE), '{ "version": 1, "reader": "regex", "files": [] }\n');
    await p.write('src/lib/api.ts', 'export const api = 2;\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'auth')?.depChanged).toEqual(['src/features/auth/use-auth.ts']);
    expect(byModule(r.modules, 'lib')?.depChanged).toEqual(['src/lib/token.ts']);
  });
});

describe('runStale — F2: NEW once, under the first module by name (code-map BR8, AC7)', () => {
  it('AC7 F2: two notes cover src/ → the unlisted src/c.ts is NEW only under the first module by name', async () => {
    const p = await project(SRC);
    await p.note('zeta', ['src/a.ts']);
    await p.note('alpha', ['src/b.ts']);
    await p.write('src/c.ts', 'c\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'alpha')?.new).toEqual(['src/c.ts']);
    expect(byModule(r.modules, 'zeta')?.new).toEqual([]);
  });
});
