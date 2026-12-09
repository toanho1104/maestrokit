import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { stringify, parse } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMap } from '@maestrokit/core/code-map.js';
import { CODE_FIXTURE_SOURCES, setupCodeProject, type CodeProject, type MapFile } from '../helpers/code-project.js';
import { blobShaOf } from '../helpers/knowledge-project.js';
import { readJson, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(o: { typescript?: boolean } = {}): Promise<CodeProject> {
  const p = await setupCodeProject(o);
  cleanup.push(p.root);
  return p;
}
const MAP_FILE = ['.maestrokit', 'knowledge', 'map', 'files.json'];
const mapFile = (p: CodeProject, ...rel: string[]): Promise<MapFile> => readJson<MapFile>(path.join(p.dir, ...(rel.length > 0 ? rel : MAP_FILE)));
const entry = (m: MapFile, file: string) => m.files.find((f) => f.path === file);
const imp = (m: MapFile, file: string, specifier: string) => entry(m, file)?.imports.find((i) => i.specifier === specifier);

describe('buildMap — files read (BR2, BR4, AC2)', () => {
  it('AC2: writes files.json with only the source files, sorted by path', async () => {
    const p = await project();
    // places BR2 always skips, plus files that are not source
    for (const rel of ['node_modules/pkg/index.js', 'ios/Pods/x.js', 'android/app/y.js', 'dist/out.js', 'build/b.js', '.expo/e.ts', 'src/.hidden/h.ts', 'src/data.json', 'src/assets/logo.png']) {
      await p.write(rel, 'export const x = 1;\n');
    }
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.version).toBe(2);
    expect(m.files.map((f) => f.path)).toEqual([...CODE_FIXTURE_SOURCES]);
  });

  it('AC2 (BR4): each entry has path, sha (git blob sha), exports, imports; the reader is named', async () => {
    const p = await project();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.reader ?? m.files[0]?.reader).toBe('regex');
    for (const f of m.files) {
      expect(Object.keys(f)).toEqual(expect.arrayContaining(['path', 'sha', 'exports', 'imports']));
      expect(f.sha.length).toBeGreaterThanOrEqual(7);
      expect((await blobShaOf(p.abs(f.path))).startsWith(f.sha), f.path).toBe(true);
    }
  });

  it('AC2: the first run reads every file', async () => {
    const p = await project();
    const r = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(r.reRead).toBe(CODE_FIXTURE_SOURCES.length);
  });

  it('AC2: a second run with nothing changed reads nothing and writes the same bytes (no timestamp)', async () => {
    const p = await project();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const before = await readFile(path.join(p.dir, ...MAP_FILE), 'utf8');
    const r = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(r.reRead).toBe(0);
    expect(await readFile(path.join(p.dir, ...MAP_FILE), 'utf8')).toBe(before);
    expect(before).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  });

  it('AC2: after editing one file only that file is re-read, and its facts are updated', async () => {
    const p = await project();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    await p.write('src/utils/format.ts', 'export function format(v: number): string {\n  return String(v);\n}\nexport const PI = 3.14;\n');
    const r = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(r.reRead).toBe(1);
    const m = await mapFile(p);
    expect(entry(m, 'src/utils/format.ts')?.exports.map((e) => e.name).sort()).toEqual(['PI', 'format']);
    expect(entry(m, 'src/utils/format.ts')?.sha).toBe((await blobShaOf(p.abs('src/utils/format.ts'))).slice(0, entry(m, 'src/utils/format.ts')?.sha.length));
  });

  it('AC2 (BR4): a new file is read (count 1) and a deleted file leaves the map', async () => {
    const p = await project();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    await p.write('src/hooks/use-theme.ts', 'export function useTheme() {}\n');
    await rm(p.abs('src/lib/storage.js'));
    const r = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(r.reRead).toBe(1);
    const paths = (await mapFile(p)).files.map((f) => f.path);
    expect(paths).toContain('src/hooks/use-theme.ts');
    expect(paths).not.toContain('src/lib/storage.js');
  });

  // Changed for git-required init (BR6, AC7): the map reads the default globs only; a leftover stack.yaml source_globs is ignored.
  it('AC7 (BR2): a leftover stack.yaml source_globs is ignored — the default globs decide', async () => {
    const p = await project();
    const profile = parse(await readFile(path.join(REPO_ROOT, 'fixtures', 'legacy', 'react-native-stack.yaml'), 'utf8')) as Record<string, unknown>;
    profile.source_globs = ['src/features/**/*.{ts,tsx}'];
    await writeText(p.abs('.maestrokit/stack.yaml'), stringify(profile));
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect((await mapFile(p)).files.map((f) => f.path)).toEqual([...CODE_FIXTURE_SOURCES]);
  });

  it('AC2 (BR9): knowledgeDir writes <dir>/map/files.json', async () => {
    const p = await project();
    await buildMap({ name: maestrokit.name, cwd: p.dir, knowledgeDir: 'docs/dev/knowledge' });
    const m = await mapFile(p, 'docs', 'dev', 'knowledge', 'map', 'files.json');
    expect(m.files.map((f) => f.path)).toEqual([...CODE_FIXTURE_SOURCES]);
  });
});

describe('buildMap — import resolution in the map (BR3, AC3)', () => {
  it.each([false, true])('AC3: typescript=%s → @/lib/api, ./Button, react resolved as AC3 says', async (typescript) => {
    const p = await project({ typescript });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(imp(m, 'src/features/auth/use-auth.ts', '@/lib/api')?.resolved).toBe('src/lib/api.ts');
    expect(imp(m, 'src/components/card.tsx', './Button')?.resolved).toBe('src/components/Button.tsx');
    expect(imp(m, 'src/components/Button.tsx', 'react')?.resolved).toBeNull();
    expect(imp(m, 'src/features/auth/screens/login-screen.tsx', '@/features/auth')?.resolved).toBe('src/features/auth/index.ts');
    expect(imp(m, 'src/features/auth/screens/login-screen.tsx', '../../../components/Button')?.resolved).toBe('src/components/Button.tsx');
    expect(imp(m, 'src/features/settings/settings-screen.tsx', '../auth')?.resolved).toBe('src/features/auth/index.ts');
  });

  it('AC3 (plan Errors): invalid tsconfig.json → paths ignored (@/lib/api → null), relative imports still resolve', async () => {
    const p = await project();
    await p.write('tsconfig.json', '{ "compilerOptions": { "paths": ');
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(imp(m, 'src/features/auth/use-auth.ts', '@/lib/api')?.resolved).toBeNull();
    expect(imp(m, 'src/components/card.tsx', './Button')?.resolved).toBe('src/components/Button.tsx');
  });
});

describe('buildMap — both readers on the fixture (BR1, AC1)', () => {
  it('AC1: the typescript reader is used when the project has typescript', async () => {
    const p = await project({ typescript: true });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.reader ?? m.files[0]?.reader).toBe('typescript');
  });

  it('AC1: typescript present and absent give the same exports and imports for every fixture file', async () => {
    const withTs = await project({ typescript: true });
    const without = await project();
    await buildMap({ name: maestrokit.name, cwd: withTs.dir });
    await buildMap({ name: maestrokit.name, cwd: without.dir });
    const facts = (m: MapFile) =>
      m.files.map((f) => ({
        path: f.path,
        exports: f.exports.map((e) => JSON.stringify([e.name, e.kind, e.from ?? null])).sort(),
        imports: f.imports.map((i) => JSON.stringify([i.specifier, [...i.names].sort(), i.resolved])).sort(),
      }));
    expect(facts(await mapFile(without))).toEqual(facts(await mapFile(withTs)));
  });
});
