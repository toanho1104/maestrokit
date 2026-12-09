import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { parse as parseYaml } from 'yaml';
import { MaestroError } from './errors.js';
import { ProjectManifestSchema } from './schemas/manifest.js';
import { PubspecSchema, type Pubspec } from './schemas/pubspec.js';


/** What a pubspec describes: a Flutter app, a Flutter plugin, or anything else (pure Dart). */
export function pubspecKind(p: Pubspec): 'app' | 'plugin' | 'dart' {
  const flutterDep = isMapping(p.dependencies) ? p.dependencies.flutter : undefined;
  if (!isMapping(flutterDep) || flutterDep.sdk !== 'flutter') return 'dart';
  return isMapping(p.flutter) && isMapping(p.flutter.plugin) ? 'plugin' : 'app';
}

export interface LanguageFact {
  readonly name: string;
  readonly files: number;
  /** Percentage 0–100 of the files with a known language. */
  readonly share: number;
  /** Top folders (first two path segments), most files first, at most 3. */
  readonly folders: string[];
}

export interface ManifestFact {
  /** Project-relative POSIX path. */
  readonly path: string;
  /** The manifest file name (`package.json`, `go.mod`, `*.csproj` → `.csproj`). */
  readonly kind: string;
  /** Dependency names (package.json, pubspec.yaml); empty for other kinds. */
  readonly dependencies: string[];
  readonly flutterSdk?: boolean;
  readonly plugin?: boolean;
}

export interface ProjectFacts {
  readonly languages: LanguageFact[];
  readonly manifests: ManifestFact[];
  /** Files with a known language. */
  readonly files: number;
}

/** Extension → language (BR2); detection only, independent of the code-map readers. */
const LANGUAGES: Readonly<Record<string, string>> = {
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript',
  '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.dart': 'Dart', '.py': 'Python', '.go': 'Go', '.kt': 'Kotlin', '.kts': 'Kotlin', '.swift': 'Swift',
  '.java': 'Java', '.cs': 'C#', '.php': 'PHP', '.rb': 'Ruby', '.rs': 'Rust',
  '.c': 'C', '.h': 'C', '.cpp': 'C++', '.cc': 'C++', '.cxx': 'C++', '.hpp': 'C++',
  '.m': 'Objective-C', '.mm': 'Objective-C', '.scala': 'Scala', '.ex': 'Elixir', '.exs': 'Elixir',
  '.lua': 'Lua', '.vue': 'Vue', '.svelte': 'Svelte', '.sh': 'Shell', '.r': 'R', '.R': 'R',
};

/** Manifest file names (BR3); `.csproj` matches any `*.csproj`. */
const MANIFESTS = new Set([
  'package.json', 'pubspec.yaml', 'go.mod', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'composer.json',
  'Gemfile', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Package.swift',
]);

/** Vendored or generated paths that are never counted (BR1). */
const SKIP_DIRS = new Set(['vendor', 'node_modules', 'Pods', 'build', 'dist', '.dart_tool', '.git']);
const SKIP_NAMES = /\.g\.dart$|\.freezed\.dart$|\.min\.js$|\.pb\.go$/;

/** The language of a file extension (with the dot), or undefined. */
export const languageOf = (ext: string): string | undefined => LANGUAGES[ext];

const skipped = (file: string): boolean => {
  const parts = file.split('/');
  return parts.slice(0, -1).some((p) => SKIP_DIRS.has(p)) || SKIP_NAMES.test(parts.at(-1) ?? '');
};

/** Tracked and untracked (not ignored) files of the project folder, folder-relative POSIX. */
async function projectFiles(dir: string, name: string): Promise<string[]> {
  const r = await execa('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: dir, reject: false, timeout: 60_000 });
  if (r.exitCode !== 0) {
    throw new MaestroError('NOT_A_GIT_REPO', 'Not a git repository — run `git init` first', { hint: `${name} needs git to know which files belong to the project.` });
  }
  return [...new Set(String(r.stdout).split('\0').filter((f) => f !== ''))].sort();
}

const folderOf = (file: string): string => {
  const dir = path.posix.dirname(file);
  return dir === '.' ? '.' : dir.split('/').slice(0, 2).join('/');
};

function languages(files: readonly string[]): { list: LanguageFact[]; total: number } {
  const byLang = new Map<string, Map<string, number>>();
  let total = 0;
  for (const file of files) {
    const name = LANGUAGES[path.posix.extname(file)];
    if (name === undefined) continue;
    total += 1;
    const folders = byLang.get(name) ?? new Map<string, number>();
    const folder = folderOf(file);
    folders.set(folder, (folders.get(folder) ?? 0) + 1);
    byLang.set(name, folders);
  }
  const list = [...byLang].map(([name, folders]) => {
    const count = [...folders.values()].reduce((a, b) => a + b, 0);
    const top = [...folders].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([f]) => f);
    return { name, files: count, share: (count * 100) / total, folders: top };
  });
  list.sort((a, b) => b.files - a.files || (a.name < b.name ? -1 : 1));
  return { list, total };
}

const manifestKind = (file: string): string | null => {
  const base = path.posix.basename(file);
  if (MANIFESTS.has(base)) return base;
  return base.endsWith('.csproj') ? '.csproj' : null;
};

async function readText(dir: string, rel: string): Promise<string | null> {
  try {
    return (await readFile(path.join(dir, ...rel.split('/')), 'utf8')).replace(/^\uFEFF/, '');
  } catch {
    return null;
  }
}

const isMapping = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

async function manifestFact(dir: string, rel: string, kind: string): Promise<ManifestFact> {
  if (kind === 'package.json') {
    const text = await readText(dir, rel);
    let deps: string[] = [];
    try {
      const parsed = ProjectManifestSchema.safeParse(JSON.parse(text ?? ''));
      if (parsed.success) deps = [...Object.keys(parsed.data.dependencies ?? {}), ...Object.keys(parsed.data.devDependencies ?? {})];
    } catch {
      // unreadable or invalid JSON: listed without dependencies
    }
    return { path: rel, kind, dependencies: [...new Set(deps)] };
  }
  if (kind === 'pubspec.yaml') {
    let raw: unknown = null;
    try {
      raw = parseYaml((await readText(dir, rel)) ?? '');
    } catch {
      // invalid YAML: listed without dependencies
    }
    const parsed = PubspecSchema.safeParse(isMapping(raw) ? raw : {});
    if (!parsed.success) return { path: rel, kind, dependencies: [] };
    const dev = isMapping(raw) && isMapping(raw.dev_dependencies) ? Object.keys(raw.dev_dependencies) : [];
    const deps = [...new Set([...Object.keys(parsed.data.dependencies ?? {}), ...dev])];
    const pk = pubspecKind(parsed.data);
    return { path: rel, kind, dependencies: deps, flutterSdk: pk !== 'dart', plugin: pk === 'plugin' };
  }
  return { path: rel, kind, dependencies: [] };
}

/** Languages and manifests of the project folder `dir` (0 AI tokens). Needs git (BR1). */
export async function detectProject(dir: string, name: string): Promise<ProjectFacts> {
  const files = (await projectFiles(dir, name)).filter((f) => !skipped(f));
  const { list, total } = languages(files);
  const manifests: ManifestFact[] = [];
  for (const file of files) {
    const kind = manifestKind(file);
    if (kind !== null) manifests.push(await manifestFact(dir, file, kind));
  }
  return { languages: list, manifests, files: total };
}
