import { readFile } from 'node:fs/promises';
import { writeFileAtomic } from './atomic-write.js';
import path from 'node:path';
import { glob } from 'tinyglobby';
import { loadReader, type ExportFact, type ImportFact } from './code/reader.js';
import { resolveImport, type ResolveContext } from './code/resolve.js';
import { gitBlobSha } from './hash.js';
import { readPubspec } from './project.js';
import { DEFAULT_KNOWLEDGE_DIR } from './knowledge-dir.js';
import { renderFolders, writeCodeMapMd } from './code-map-md.js';

export interface MapEntry {
  readonly path: string;
  readonly sha: string;
  readonly exports: ExportFact[];
  readonly imports: ImportFact[];
}

export interface CodeMap {
  readonly version: 2;
  readonly reader: string;
  readonly files: MapEntry[];
}

const SHA_LENGTH = 12;
const DEFAULT_GLOBS = ['**/*.{ts,tsx,js,jsx}'];
const IGNORE = ['**/node_modules/**', 'ios/**', 'android/**', 'dist/**', 'build/**'];
const MANIFESTS = ['**/package.json', '**/pubspec.yaml'];
const PACKAGE_DIRS = ['ios', 'android', 'dist', 'build'];

/** `IGNORE` plus ios, android, dist and build next to every package manifest (`package.json`, `pubspec.yaml`) at any depth. */
async function ignoreGlobs(cwd: string): Promise<string[]> {
  const roots = new Set(
    (await glob(MANIFESTS, { cwd, ignore: ['**/node_modules/**'], onlyFiles: true, dot: false })).map((f) => path.posix.dirname(f)),
  );
  roots.delete('.');
  return [...IGNORE, ...[...roots].sort().flatMap((r) => PACKAGE_DIRS.map((d) => `${r}/${d}/**`))];
}

/** pubspec `name` when it is a string; missing or invalid pubspec → null. */
async function dartPackageName(cwd: string, name: string): Promise<string | null> {
  try {
    const pkgName = (await readPubspec(cwd, name))?.name;
    return typeof pkgName === 'string' && pkgName !== '' ? pkgName : null;
  } catch {
    return null;
  }
}

/** tsconfig `paths` + `baseUrl`; comments and trailing commas allowed; invalid → none and a warning. */
async function tsconfigPaths(cwd: string): Promise<{ paths: Record<string, string[]>; baseUrl: string; warning?: string }> {
  let text: string;
  try {
    text = await readFile(path.join(cwd, 'tsconfig.json'), 'utf8');
  } catch {
    return { paths: {}, baseUrl: '.' };
  }
  try {
    const clean = text
      .replace(/("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m, s: string | undefined) => s ?? '')
      .replace(/,(\s*[}\]])/g, '$1');
    const data = JSON.parse(clean) as { compilerOptions?: { paths?: Record<string, string[]>; baseUrl?: string } };
    return { paths: data.compilerOptions?.paths ?? {}, baseUrl: data.compilerOptions?.baseUrl ?? '.' };
  } catch {
    return { paths: {}, baseUrl: '.', warning: 'tsconfig.json is not valid JSON — import aliases are ignored' };
  }
}

export function mapPath(cwd: string, knowledgeDir?: string): string {
  return path.resolve(cwd, knowledgeDir ?? DEFAULT_KNOWLEDGE_DIR, 'map', 'files.json');
}

/** `<knowledge>/code-map/`: one md per source folder. */
export function codeMapDir(cwd: string, knowledgeDir?: string): string {
  return path.resolve(cwd, knowledgeDir ?? DEFAULT_KNOWLEDGE_DIR, 'code-map');
}

async function previous(file: string): Promise<CodeMap | null> {
  try {
    const data = JSON.parse(await readFile(file, 'utf8')) as CodeMap;
    return data.version === 2 && Array.isArray(data.files) ? data : null;
  } catch {
    return null;
  }
}

/** Project-relative POSIX paths of the source files the map reads, sorted. */
async function sourceFiles(cwd: string, reader: { readonly extensions: readonly string[]; readonly defaultGlobs?: readonly string[] }): Promise<string[]> {
  return (await glob([...(reader.defaultGlobs ?? DEFAULT_GLOBS)], { cwd, ignore: await ignoreGlobs(cwd), onlyFiles: true, dot: false }))
    .filter((f) => reader.extensions.includes(path.posix.extname(f)))
    .sort();
}

/** How many source files the map would read (same globs and ignores), without reading them. */
export async function countSourceFiles(cwd: string): Promise<number> {
  return (await sourceFiles(cwd, await loadReader(cwd))).length;
}

/** Project-relative POSIX paths of the app source files the map indexes: the map's source files without the test files. */
export async function indexedAppFiles(cwd: string): Promise<Set<string>> {
  return new Set((await sourceFiles(cwd, await loadReader(cwd))).filter((f) => !isTestFile(f)));
}

const TEST_DIRS = new Set(['test', 'tests', '__tests__', 'integration_test', 'test_driver', 'e2e']);
const TEST_NAME = /\.(?:test|spec)\.[^/]+$|_test\.dart$/;

/** A test file: under a test folder (`test/`, `__tests__/`, `e2e/`…) or named `*.test.*`, `*.spec.*`, `*_test.dart`. */
export function isTestFile(file: string): boolean {
  const parts = file.split('/');
  return parts.slice(0, -1).some((p) => TEST_DIRS.has(p)) || TEST_NAME.test(parts.at(-1) ?? '');
}

/**
 * The `n` app files imported by the most other app files: importer count desc, then path asc; never-imported files
 * left out. Test files are neither listed nor counted as importers (the list feeds the knowledge tree's shared helpers).
 */
export function topImported(map: CodeMap, n: number): { file: string; importers: number; exports: string[] }[] {
  const importers = new Map<string, Set<string>>();
  for (const f of map.files) {
    if (isTestFile(f.path)) continue;
    for (const i of f.imports) {
      if (i.resolved === null || i.resolved === f.path) continue;
      const set = importers.get(i.resolved) ?? new Set<string>();
      set.add(f.path);
      importers.set(i.resolved, set);
    }
  }
  return map.files
    .filter((f) => !isTestFile(f.path) && (importers.get(f.path)?.size ?? 0) > 0)
    .map((f) => ({ file: f.path, importers: importers.get(f.path)?.size ?? 0, exports: f.exports.map((e) => e.name) }))
    .sort((a, b) => b.importers - a.importers || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .slice(0, n);
}

/** How imports resolve in this project: tsconfig paths, or the Dart package name. */
async function resolveContext(cwd: string, name: string, reader: { readonly extensions: readonly string[] }): Promise<{ ctx: ResolveContext; warning: string | undefined }> {
  const tsconfig = await tsconfigPaths(cwd);
  const dart = reader.extensions.includes('.dart');
  const ctx: ResolveContext = {
    projectDir: cwd,
    paths: tsconfig.paths,
    baseUrl: tsconfig.baseUrl,
    ...(dart ? { dartPackage: await dartPackageName(cwd, name) } : {}),
  };
  return { ctx, warning: tsconfig.warning };
}

/** The project files each of `files` imports (resolved), read from those files only; nothing is written. A file that cannot be read has no imports. */
export async function importsOfFiles(cwd: string, name: string, files: readonly string[]): Promise<Map<string, string[]>> {
  const reader = await loadReader(cwd);
  const { ctx } = await resolveContext(cwd, name, reader);
  const out = new Map<string, string[]>();
  for (const file of files) {
    if (!reader.extensions.includes(path.posix.extname(file))) continue;
    try {
      const facts = reader.read(file, await readFile(path.join(cwd, ...file.split('/')), 'utf8'));
      out.set(file, facts.imports.flatMap((i) => resolveImport(file, i.specifier, ctx) ?? []));
    } catch {
      out.set(file, []);
    }
  }
  return out;
}

/** Reads the project's source files into `<knowledge>/map/files.json`, re-reading only changed files. */
export async function buildMap(o: {
  cwd: string;
  name: string;
  knowledgeDir?: string;
  /** compute only: write neither the map nor the md code map */
  readOnly?: boolean;
}): Promise<{ map: CodeMap; reRead: number; warnings: string[]; mdWritten: number; mdDeleted: number }> {
  const reader = await loadReader(o.cwd);
  const files = await sourceFiles(o.cwd, reader);
  const out = mapPath(o.cwd, o.knowledgeDir);
  const old = await previous(out);
  const oldByPath = new Map((old?.reader === reader.id ? old.files : []).map((f) => [f.path, f]));
  const { ctx, warning } = await resolveContext(o.cwd, o.name, reader);

  let reRead = 0;
  const entries: MapEntry[] = [];
  for (const file of files) {
    const abs = path.join(o.cwd, ...file.split('/'));
    const sha = (await gitBlobSha(abs)).slice(0, SHA_LENGTH);
    let facts = oldByPath.get(file);
    if (facts?.sha !== sha) {
      facts = { path: file, sha, ...reader.read(file, await readFile(abs, 'utf8')) };
      reRead += 1;
    }
    entries.push({
      path: file,
      sha,
      exports: facts.exports,
      imports: facts.imports.map((i) => ({ specifier: i.specifier, names: i.names, resolved: resolveImport(file, i.specifier, ctx) })),
    });
  }
  const map: CodeMap = { version: 2, reader: reader.id, files: entries };
  const text = `${JSON.stringify(map, null, 2)}\n`;
  if (o.readOnly === true) return { map, reRead, warnings: warning === undefined ? [] : [warning], mdWritten: 0, mdDeleted: 0 };
  const before = await readFile(out, 'utf8').catch(() => null);
  if (before !== text) {
    await writeFileAtomic(out, text);
  }
  // the md code map is rendered from the map in memory; only changed md files are written
  const md = await writeCodeMapMd(codeMapDir(o.cwd, o.knowledgeDir), renderFolders(map, o.name));
  return { map, reRead, warnings: warning === undefined ? [] : [warning], mdWritten: md.written, mdDeleted: md.deleted };
}

/** Where `name` is exported and which files import it, one level of re-export followed. */
export function findName(map: CodeMap, name: string): { definitions: { file: string; kind: string }[]; importers: string[] } {
  const definitions = map.files.flatMap((f) =>
    f.exports.filter((e) => e.name === name && e.kind !== 'reexport').map((e) => ({ file: f.path, kind: e.kind })),
  );
  const defFiles = new Set(definitions.map((d) => d.file));
  const byPath = new Map(map.files.map((f) => [f.path, f]));
  // barrels: files that re-export `name` from a definition file
  const barrels = new Set<string>();
  for (const f of map.files) {
    for (const e of f.exports) {
      if (e.kind !== 'reexport' || (e.name !== name && e.name !== '*')) continue;
      const target = f.imports.find((i) => i.specifier === e.from)?.resolved;
      if (target != null && defFiles.has(target)) barrels.add(f.path);
    }
  }
  const importers = new Set<string>();
  for (const f of map.files) {
    if (barrels.has(f.path)) continue;
    for (const i of f.imports) {
      if (i.resolved === null) continue;
      if (!(defFiles.has(i.resolved) || barrels.has(i.resolved))) continue;
      if (i.names.includes(name) || (i.names.includes('*') && byPath.has(i.resolved))) importers.add(f.path);
    }
  }
  return { definitions, importers: [...importers].sort() };
}
