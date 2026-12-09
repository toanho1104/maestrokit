import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execa } from 'execa';
import { parse } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { hasRootFile, packagePath, repoPath, WORKSPACE_ROOT } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

// The shared engine lives in packages/core (`@maestrokit/core`, private, never published) and is bundled into the
// `maestrokit` build; packages/dev keeps only the edition (cli.ts, main.ts); the command logic is in packages/core/src/commands.
// AC1, AC2, AC3 (manifest), AC6, AC7, AC8, AC9 (docs). The packed tarball (AC3) and `where` across the two packages
// (AC9) need the build: test/cli/core-package-cli.test.ts.
// Repo-level files are read through helpers/repo-root.ts; private-repo files are skipped in the public copy.

const CORE = 'packages/core';
const DEV = 'packages/dev';
const CORE_NAME = '@maestrokit/core';
/** The private repo holds CLAUDE.md, docs/, .claude/ and the sync script; the public copy does not. */
const PRIVATE = hasRootFile('CLAUDE.md');
const SYNC_SCRIPT = 'scripts/sync-public.mjs';

interface Manifest {
  name?: string;
  version?: string;
  private?: boolean;
  type?: string;
  bin?: unknown;
  files?: unknown;
  publishConfig?: unknown;
  workspaces?: string[];
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  bundledDependencies?: unknown;
  bundleDependencies?: unknown;
}

const text = (rel: string): string => (hasRootFile(rel) ? readFileSync(repoPath(rel), 'utf8').replace(/\r\n/g, '\n') : '');
/** A manifest, or `{}` when the file is not there yet (the assertions then say what is missing). */
const manifest = (rel: string): Manifest => (hasRootFile(rel) ? (JSON.parse(text(rel)) as Manifest) : {});
const coreManifest = (): Manifest => manifest(`${CORE}/package.json`);
const devManifest = (): Manifest => manifest(`${DEV}/package.json`);

/** Every source file below a repo folder, as POSIX paths relative to the repository root (empty when missing). */
function sources(rel: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    if (!hasRootFile(dir)) return;
    for (const entry of readdirSync(repoPath(dir), { withFileTypes: true })) {
      const child = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(entry.name)) out.push(child);
    }
  };
  walk(rel);
  return out.sort();
}

/** Module specifiers of the static, dynamic and re-export imports of a source text. */
function specifiers(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\sfrom\s*)?['"]([^'"\n]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) for (const m of source.matchAll(pattern)) if (m[1] !== undefined) found.push(m[1]);
  return found;
}

interface Import {
  /** importing file, POSIX, relative to the repository root */
  file: string;
  specifier: string;
  /** for a relative specifier: its target, POSIX, relative to the repository root (`../…` when it leaves the repo) */
  target?: string;
}
function imports(folder: string): Import[] {
  return sources(folder).flatMap((file) =>
    specifiers(text(file)).map((specifier) => {
      if (!specifier.startsWith('.')) return { file, specifier };
      const abs = path.resolve(path.dirname(repoPath(file)), specifier);
      return { file, specifier, target: path.relative(WORKSPACE_ROOT, abs).split(path.sep).join('/') };
    }),
  );
}
const isCoreSpecifier = (specifier: string): boolean => specifier === CORE_NAME || specifier.startsWith(`${CORE_NAME}/`);
const show = (list: Import[]): string[] => list.map((i) => `${i.file} → ${i.specifier}`);

describe('core package — packages/core (AC1)', () => {
  it('AC1: packages/core/package.json is @maestrokit/core: private, ESM, no bin, no files, nothing that publishes it', () => {
    const core = coreManifest();
    expect(core.name).toBe(CORE_NAME);
    expect(core.private).toBe(true);
    expect(core.type).toBe('module');
    expect(core.bin).toBeUndefined();
    expect(core.files).toBeUndefined();
    expect(core.publishConfig).toBeUndefined();
  });

  // The old `core/` folder is flattened into packages/core/src; schemas/, code/, lib/ and checks/ keep their folders.
  it.each([
    ['code-map.ts'],
    ['schemas/record.ts'],
    ['lib/output.ts'],
    ['checks/skill-versions.ts'],
  ])('AC1: packages/core/src holds the engine module %s', (suffix) => {
    const files = sources(`${CORE}/src`);
    expect(files).toContain(`${CORE}/src/${suffix}`);
    expect(files.filter((file) => file.endsWith(`/${suffix}`))).toHaveLength(1);
    expect(hasRootFile(`${CORE}/src/core`), `${CORE}/src/core`).toBe(false);
  });

  it('AC1: packages/core has its own tsconfig and a README that says it is internal and bundled into each edition', () => {
    expect(hasRootFile(`${CORE}/tsconfig.json`), `${CORE}/tsconfig.json`).toBe(true);
    const readme = text(`${CORE}/README.md`);
    expect(readme).toContain(CORE_NAME);
    expect(readme).toMatch(/\binternal\b/i);
    expect(readme).toMatch(/\bbundled\b/i);
    expect(readme).toMatch(/\bedition/i);
  });

  it('AC1: the root lock links packages/core as the @maestrokit/core workspace, and the workspace covers it', () => {
    interface Lock {
      packages?: Record<string, { name?: string; link?: boolean; resolved?: string }>;
    }
    const lock = JSON.parse(text('package-lock.json')) as Lock;
    expect(manifest('package.json').workspaces).toEqual(['packages/*']);
    expect(lock.packages?.[CORE]?.name).toBe(CORE_NAME);
    expect(lock.packages?.[`node_modules/${CORE_NAME}`]).toMatchObject({ resolved: CORE, link: true });
    expect(hasRootFile(`${CORE}/package-lock.json`)).toBe(false);
  });
});

describe('core package — packages/dev keeps only the edition (AC2)', () => {
  it('AC2: packages/dev/src holds cli.ts, main.ts and edition.ts and nothing else', () => {
    expect(readdirSync(packagePath('src')).sort()).toEqual(['cli.ts', 'edition.ts', 'main.ts']);
  });

  it('AC2: packages/dev/src reaches the engine through the package name', () => {
    const viaName = imports(`${DEV}/src`).filter((i) => isCoreSpecifier(i.specifier));
    const importers = new Set(viaName.map((i) => i.file));
    // The registry (main.ts) uses the engine, the commands included.
    expect(importers.has(`${DEV}/src/main.ts`), 'main.ts imports @maestrokit/core').toBe(true);
  });

  it('AC2: no relative import in packages/dev/src leaves packages/dev/src or points at a moved folder', () => {
    const all = imports(`${DEV}/src`);
    expect(all.length).toBeGreaterThan(0);
    const leaving = all.filter(
      (i) => i.target !== undefined && (!i.target.startsWith(`${DEV}/src/`) || /^packages\/dev\/src\/(core|lib|checks)(\/|$)/.test(i.target)),
    );
    expect(show(leaving)).toEqual([]);
    // A relative import that resolves to nothing is a leftover of the move.
    const dangling = all.filter((i) => {
      if (i.target === undefined) return false;
      const base = i.target.replace(/\.(js|mjs|cjs)$/, '');
      return !['.ts', '.tsx', '.mts', '.cts', '/index.ts'].some((ext) => hasRootFile(`${base}${ext}`)) && !hasRootFile(i.target);
    });
    expect(show(dangling)).toEqual([]);
  });

  it('AC2: packages/core/src never imports from packages/dev (no relative path out of the package, no `maestrokit` import)', () => {
    const all = imports(`${CORE}/src`);
    expect(sources(`${CORE}/src`).length, `${CORE}/src has source files`).toBeGreaterThan(0);
    const out = all.filter((i) =>
      i.target === undefined ? i.specifier === 'maestrokit' || i.specifier.startsWith('maestrokit/') : !i.target.startsWith(`${CORE}/`),
    );
    expect(show(out)).toEqual([]);
    // The engine does not import itself by its package name either (that would need the workspace link at run time).
    expect(show(all.filter((i) => isCoreSpecifier(i.specifier)))).toEqual([]);
  });

  it('AC2: the engine holds no edition wording: no flow command name (mk-feat, mk-fix) in packages/core/src', () => {
    const files = sources(`${CORE}/src`);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => /\bmk-(feat|fix)\b/.test(text(file)))).toEqual([]);
  });
});

describe('core package — the published manifest stays self-contained (AC3)', () => {
  it('AC3: packages/dev/package.json does not depend on @maestrokit/core at run time (a devDependencies link is fine)', () => {
    const dev = devManifest();
    expect(dev.name).toBe('maestrokit');
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'] as const) {
      expect(Object.keys(dev[field] ?? {}), field).not.toContain(CORE_NAME);
    }
    expect(JSON.stringify(dev.bundledDependencies ?? dev.bundleDependencies ?? [])).not.toContain(CORE_NAME);
    // The check is about a workspace that has the core package: without it there is nothing to bundle.
    expect(coreManifest().name).toBe(CORE_NAME);
  });

  it('AC3: every third-party module packages/core/src imports is a runtime dependency of maestrokit (it ends up in its bundle)', () => {
    const files = sources(`${CORE}/src`);
    expect(files.length).toBeGreaterThan(0);
    const runtime = Object.keys(devManifest().dependencies ?? {});
    const bare = imports(`${CORE}/src`).filter((i) => i.target === undefined && !i.specifier.startsWith('node:'));
    const packageOf = (specifier: string): string => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
    // `typescript` is loaded from the user's project when it has one (optional, never shipped).
    const missing = bare.filter((i) => !runtime.includes(packageOf(i.specifier)) && packageOf(i.specifier) !== 'typescript');
    expect(show(missing)).toEqual([]);
  });
});

// --- AC6 -------------------------------------------------------------------------------------------------------------

interface ChangesetPackage {
  dir: string;
  relativeDir: string;
  packageJson: Manifest & { name: string };
}
interface ChangesetPackages {
  rootDir: string;
  rootPackage?: ChangesetPackage;
  packages: ChangesetPackage[];
  tool: { type: string };
}
interface ChangesetConfig {
  ignore: readonly string[];
  privatePackages: { version: boolean; tag: boolean };
}
interface ConfigModule {
  validateConfig: (
    json: unknown,
    packages: ChangesetPackages,
  ) => { config: ChangesetConfig | undefined; warnings: string[]; errors: string[] | undefined };
}
interface SkipModule {
  shouldSkipPackage: (pkg: ChangesetPackage, o: { ignore: readonly string[]; allowPrivatePackages: boolean }) => boolean;
}
/** The installed changesets modules (dependencies of `@changesets/cli`, a root devDependency), loaded by path. */
const installed = async <T>(rel: string): Promise<T> => (await import(pathToFileURL(repoPath(rel)).href)) as T;

/** The workspace packages as changesets sees them: one per folder of packages/ with a manifest. */
function workspacePackages(): ChangesetPackages {
  const toPackage = (relativeDir: string): ChangesetPackage => ({
    dir: relativeDir === '.' ? WORKSPACE_ROOT : repoPath(relativeDir),
    relativeDir,
    packageJson: manifest(relativeDir === '.' ? 'package.json' : `${relativeDir}/package.json`) as Manifest & { name: string },
  });
  const packages = readdirSync(repoPath('packages'))
    .filter((name) => existsSync(repoPath(`packages/${name}/package.json`)))
    .map((name) => toPackage(`packages/${name}`));
  return { rootDir: WORKSPACE_ROOT, rootPackage: toPackage('.'), packages, tool: { type: 'npm' } };
}
async function changesetState(): Promise<{ errors: string[]; skipped: string[]; released: string[]; config: ChangesetConfig | undefined }> {
  const { validateConfig } = await installed<ConfigModule>('node_modules/@changesets/config/dist/index.mjs');
  const { shouldSkipPackage } = await installed<SkipModule>('node_modules/@changesets/should-skip-package/dist/index.mjs');
  const packages = workspacePackages();
  const result = validateConfig(JSON.parse(text('.changeset/config.json')), packages);
  const config = result.config;
  if (config === undefined) return { errors: result.errors ?? ['no config'], skipped: [], released: [], config };
  const skip = (pkg: ChangesetPackage): boolean =>
    shouldSkipPackage(pkg, { ignore: config.ignore, allowPrivatePackages: config.privatePackages.version });
  return {
    errors: result.errors ?? [],
    skipped: packages.packages.filter(skip).map((p) => p.packageJson.name),
    released: packages.packages.filter((p) => !skip(p)).map((p) => p.packageJson.name),
    config,
  };
}
/** Package names in the front matter of every `.changeset/*.md` entry. */
function changesetEntries(): { file: string; names: string[] }[] {
  return readdirSync(repoPath('.changeset'))
    .filter((name) => name.endsWith('.md') && name.toLowerCase() !== 'readme.md')
    .map((name) => {
      const front = /^---\n([\s\S]*?)\n---/.exec(text(`.changeset/${name}`));
      const data = (front?.[1] === undefined ? {} : (parse(front[1]) as Record<string, string> | null)) ?? {};
      return { file: name, names: Object.keys(data) };
    });
}

// The public copy has no packages/vibe (maestrokit-vibe is private to the dev repo): the expected set follows the folders.
const WORKSPACE_PACKAGES = [CORE_NAME, 'maestrokit', ...(hasRootFile('packages/vibe/package.json') ? ['maestrokit-vibe'] : [])].sort();

describe('core package — changesets (AC6)', () => {
  it('AC6: the installed changesets accepts .changeset/config.json with every package of the workspace', async () => {
    const state = await changesetState();
    expect(state.errors).toEqual([]);
    expect([...state.skipped, ...state.released].sort()).toEqual(WORKSPACE_PACKAGES);
  });

  it('AC6: a release versions and tags maestrokit and maestrokit-vibe; @maestrokit/core is skipped and private packages get no tag', async () => {
    const state = await changesetState();
    expect([...state.released].sort()).toEqual(['maestrokit', 'maestrokit-vibe']);
    expect([...state.skipped].sort()).toEqual(WORKSPACE_PACKAGES.filter((n) => n !== 'maestrokit' && n !== 'maestrokit-vibe'));
    expect(state.skipped).toContain(CORE_NAME);
    expect(state.config?.privatePackages.tag).toBe(false);
    expect(hasRootFile(`${CORE}/CHANGELOG.md`), `${CORE}/CHANGELOG.md`).toBe(false);
  });

  it('AC6: the config uses only options of the installed schema', () => {
    interface Schema {
      properties: Record<string, unknown>;
    }
    const schema = JSON.parse(text('node_modules/@changesets/config/schema.json')) as Schema;
    const written = JSON.parse(text('.changeset/config.json')) as Record<string, unknown>;
    expect(Object.keys(written).filter((key) => key !== '$schema' && !(key in schema.properties))).toEqual([]);
  });

  it('AC6: every existing changeset entry names only released packages, and pre mode is still the beta tag', async () => {
    const state = await changesetState();
    const entries = changesetEntries();
    expect(state.released).not.toContain(CORE_NAME);
    expect(state.skipped).toContain(CORE_NAME);
    expect(entries.filter((e) => e.names.length === 0 || e.names.some((name) => !state.released.includes(name)))).toEqual([]);
    interface Pre {
      mode?: string;
      tag?: string;
      initialVersions?: Record<string, string>;
    }
    const pre = JSON.parse(text('.changeset/pre.json')) as Pre;
    expect(pre.mode).toBe('pre');
    expect(pre.tag).toBe('beta');
    expect(Object.keys(pre.initialVersions ?? {})).not.toContain(CORE_NAME);
  });
});

// --- AC7 -------------------------------------------------------------------------------------------------------------
// scripts/sync-public.mjs replays one public commit per private commit and picks the layout from the commit's own
// tree. Three layouts now: the package at the repository root · packages/dev only · packages/dev + packages/core.
// Same temp-repo approach as sync-public-move.test.ts, with the third layout added to the history.

interface SyncModule {
  PUBLIC_PATHS: string[];
  sync: (o: { src: string; pub: string; dryRun?: boolean; log?: (line: string) => void }) => { tag: string }[];
}
const syncModule = async (): Promise<SyncModule> => (await import(pathToFileURL(repoPath(SYNC_SCRIPT)).href)) as SyncModule;

const GIT = ['-c', 'user.name=maestrokit-test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];
async function git(cwd: string, args: readonly string[], date?: string): Promise<string> {
  const env = date === undefined ? {} : { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  return (await execa('git', [...GIT, ...args], { cwd, env })).stdout;
}
async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, ...rel.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}
const commitAll = async (dir: string, message: string, date: string): Promise<void> => {
  await git(dir, ['add', '-A']);
  await git(dir, ['commit', '-q', '-m', message], date);
};
const tree = async (dir: string, rev: string): Promise<string[]> => (await git(dir, ['ls-tree', '-r', '--name-only', rev])).split('\n').filter(Boolean).sort();
const showFile = (dir: string, rev: string, rel: string): Promise<string> => git(dir, ['show', `${rev}:${rel}`]);
const subjects = async (dir: string): Promise<string[]> => (await git(dir, ['log', '--reverse', '--format=%s'])).split('\n');
const D = (day: number): string => `2026-02-0${day}T00:00:00Z`;

/** Layout 1: the package is the repository root. */
const ROOT_LAYOUT: Record<string, string> = {
  'package.json': '{"name":"maestrokit","version":"1.0.0"}\n',
  'package-lock.json': '{"name":"maestrokit","lockfileVersion":3}\n',
  'README.md': '# maestrokit\n',
  'commands/mk-feat.md': 'feat v1\n',
  'src/cli.ts': 'export {};\n',
  'src/core/engine.ts': 'export const engine = 1;\n',
};
const INTERNAL_FILES: Record<string, string> = {
  'docs/notes/index.md': 'internal\n',
  'CLAUDE.md': 'internal\n',
  [SYNC_SCRIPT]: '// internal\n',
};
/** Layout 2 in the public tree: the workspace root files and packages/dev. */
const DEV_ONLY_TREE = [
  'README.md',
  'package-lock.json',
  'package.json',
  `${DEV}/commands/mk-feat.md`,
  `${DEV}/package.json`,
  `${DEV}/src/cli.ts`,
  `${DEV}/src/core/engine.ts`,
].sort();
/** Layout 3 in the public tree: the engine moved to packages/core. */
const WITH_CORE_TREE = [
  'README.md',
  'package-lock.json',
  'package.json',
  `${CORE}/README.md`,
  `${CORE}/package.json`,
  `${CORE}/src/engine.ts`,
  `${CORE}/tsconfig.json`,
  `${DEV}/commands/mk-feat.md`,
  `${DEV}/package.json`,
  `${DEV}/src/cli.ts`,
].sort();

/**
 * Private history: root layout (already public) → the move to packages/dev → a packages/dev commit →
 * the engine moves to packages/core → a commit that touches only packages/core.
 */
async function syncFixture(tmp: string): Promise<{ src: string; pub: string }> {
  const src = path.join(tmp, 'private');
  const pub = path.join(tmp, 'public');
  await mkdir(src, { recursive: true });
  await mkdir(pub, { recursive: true });
  await git(src, ['init', '-q', '-b', 'main']);
  await git(pub, ['init', '-q', '-b', 'main']);

  for (const [rel, content] of Object.entries({ ...ROOT_LAYOUT, ...INTERNAL_FILES })) await write(src, rel, content);
  await commitAll(src, 'chore(release): 1.0.0', D(1));
  for (const [rel, content] of Object.entries(ROOT_LAYOUT)) await write(pub, rel, content);
  await commitAll(pub, 'feat: first public release', D(1));

  await mkdir(path.join(src, 'packages', 'dev'), { recursive: true });
  for (const name of ['package.json', 'commands', 'src']) await rename(path.join(src, name), path.join(src, 'packages', 'dev', name));
  await write(src, 'package.json', '{"name":"maestrokit-workspace","private":true,"workspaces":["packages/*"]}\n');
  await write(src, 'package-lock.json', '{"name":"maestrokit-workspace","lockfileVersion":3}\n');
  await commitAll(src, 'refactor: move the package to packages/dev', D(2));

  await write(src, `${DEV}/commands/mk-feat.md`, 'feat v2\n');
  await commitAll(src, 'feat: packages/dev only, a command', D(3));

  await mkdir(path.join(src, 'packages', 'core', 'src'), { recursive: true });
  await rename(path.join(src, 'packages', 'dev', 'src', 'core', 'engine.ts'), path.join(src, 'packages', 'core', 'src', 'engine.ts'));
  await write(src, `${CORE}/package.json`, '{"name":"@maestrokit/core","private":true,"type":"module"}\n');
  await write(src, `${CORE}/tsconfig.json`, '{}\n');
  await write(src, `${CORE}/README.md`, '# @maestrokit/core\n');
  await commitAll(src, 'refactor: move the engine to packages/core', D(4));

  await write(src, `${CORE}/src/engine.ts`, 'export const engine = 2;\n');
  await commitAll(src, 'fix: the engine only', D(5));
  return { src, pub };
}

// Private-repo only; the script unpacks with `tar` (Linux CI and the developer's machine).
describe.skipIf(!hasRootFile(SYNC_SCRIPT) || process.platform === 'win32')('core package — public sync with packages/core (AC7)', () => {
  let tmp = '';
  afterEach(async () => {
    if (tmp !== '') await removeDir(tmp);
    tmp = '';
  });
  async function synced(): Promise<{ src: string; pub: string; log: string[] }> {
    tmp = await makeTempDir('mk-sync-core-');
    const { src, pub } = await syncFixture(tmp);
    const log: string[] = [];
    (await syncModule()).sync({ src, pub, log: (line) => log.push(line) });
    return { src, pub, log };
  }

  it('AC7: the allowlist exports packages/core (source, manifest, tsconfig, README) and still packages/dev', async () => {
    const { PUBLIC_PATHS } = await syncModule();
    const covered = (file: string): boolean => PUBLIC_PATHS.some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p));
    const files = [`${CORE}/package.json`, `${CORE}/tsconfig.json`, `${CORE}/README.md`, `${CORE}/src/index.ts`, `${DEV}/package.json`, `${DEV}/src/cli.ts`];
    expect(files.filter((file) => !covered(file))).toEqual([]);
  });

  it('AC7: every product commit of the three layouts gets one public commit, the packages/core-only one included', async () => {
    const { pub, log } = await synced();
    expect(await subjects(pub)).toEqual([
      'feat: first public release',
      'refactor: move the package to packages/dev',
      'feat: packages/dev only, a command',
      'refactor: move the engine to packages/core',
      'fix: the engine only',
    ]);
    expect(log.filter((l) => l.includes('internal only'))).toEqual([]);
  });

  it('AC7: a commit with packages/core is exported with it, and the engine leaves packages/dev in the public tree', async () => {
    const { pub } = await synced();
    expect(await tree(pub, 'HEAD')).toEqual(WITH_CORE_TREE);
    expect(await showFile(pub, 'HEAD', `${CORE}/src/engine.ts`)).toBe('export const engine = 2;');
    expect(await showFile(pub, 'HEAD', `${CORE}/package.json`)).toContain(CORE_NAME);
  });

  it('AC7: the commit that moves the engine is exported with packages/core at that state', async () => {
    const { pub } = await synced();
    const moved = (await subjects(pub)).indexOf('refactor: move the engine to packages/core');
    expect(moved).toBe(3);
    expect(await tree(pub, 'HEAD~1')).toEqual(WITH_CORE_TREE);
    expect(await showFile(pub, 'HEAD~1', `${CORE}/src/engine.ts`)).toBe('export const engine = 1;');
  });

  it('AC7: commits of the two earlier layouts keep their own layout (packages/dev only: no packages/core)', async () => {
    tmp = await makeTempDir('mk-sync-core-');
    const { src, pub } = await syncFixture(tmp);
    await git(src, ['checkout', '-q', 'HEAD~2']); // the last commit before packages/core
    (await syncModule()).sync({ src, pub, log: () => undefined });
    expect(await subjects(pub)).toEqual(['feat: first public release', 'refactor: move the package to packages/dev', 'feat: packages/dev only, a command']);
    expect(await tree(pub, 'HEAD')).toEqual(DEV_ONLY_TREE);
    expect(await tree(pub, 'HEAD~2')).toEqual(Object.keys(ROOT_LAYOUT).sort());
  });

  it('AC7: a run that starts with packages/core in place copies a core change and still skips internal-only commits', async () => {
    const { src, pub } = await synced();
    await write(src, 'docs/notes/index.md', 'internal, changed\n');
    await write(src, 'packages/notes.md', 'not a package\n');
    await commitAll(src, 'docs: internal only', D(6));
    await write(src, `${CORE}/src/extra.ts`, 'export const extra = 1;\n');
    await commitAll(src, 'feat: the engine, a new module', D(7));
    const log: string[] = [];

    (await syncModule()).sync({ src, pub, log: (line) => log.push(line) });

    expect((await subjects(pub)).slice(-2)).toEqual(['fix: the engine only', 'feat: the engine, a new module']);
    expect(log.filter((l) => l.includes('internal only'))).toHaveLength(1);
    expect(await tree(pub, 'HEAD')).toEqual([...WITH_CORE_TREE, `${CORE}/src/extra.ts`].sort());
  });
});

// --- AC8 -------------------------------------------------------------------------------------------------------------

const RELEASE_DIR = 'docs/dev/release';
const releaseScripts = (): string[] =>
  hasRootFile(RELEASE_DIR)
    ? readdirSync(repoPath(RELEASE_DIR))
        .filter((name) => name.endsWith('.sh'))
        .map((name) => `${RELEASE_DIR}/${name}`)
    : [];
/** The path lists a publish script passes to `git diff … -- $list`: single-quoted assignments that name the build. */
function shippedLists(script: string): string[][] {
  return [...text(script).matchAll(/^\s*\w+='([^'\n]*)'\s*$/gm)]
    .map((m) => (m[1] ?? '').split(/\s+/).filter(Boolean))
    .filter((paths) => paths.includes(`${DEV}/dist`));
}

describe('core package — release scripts and CI (AC8)', () => {
  it.skipIf(!PRIVATE)('AC8: the shipped-paths check of the publish scripts includes packages/core/src next to packages/dev/src', () => {
    const lists = releaseScripts().flatMap((script) => shippedLists(script));
    expect(lists.length, 'a publish script with a shipped-paths list').toBeGreaterThan(0);
    for (const paths of lists) {
      expect(paths).toContain(`${CORE}/src`);
      expect(paths).toContain(`${DEV}/src`);
    }
    // No script still names a folder the move removed.
    expect(releaseScripts().filter((script) => /packages\/dev\/src\/(core|lib|checks)\b/.test(text(script)))).toEqual([]);
  });

  it.skipIf(!PRIVATE || process.platform === 'win32')('AC8: bash -n passes for every release script', async () => {
    const scripts = releaseScripts();
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      const r = await execa('bash', ['-n', repoPath(script)], { reject: false });
      expect(r.exitCode, `${script}: ${String(r.stderr)}`).toBe(0);
    }
  });

  it('AC8: CI has no step of its own for the core package: the root scripts cover the workspace', () => {
    interface Workflow {
      jobs?: Record<string, { steps?: { run?: string; 'working-directory'?: string }[] }>;
    }
    const ci = parse(text('.github/workflows/ci.yml')) as Workflow;
    const steps = Object.values(ci.jobs ?? {}).flatMap((job) => job.steps ?? []);
    const runs = steps.map((step) => step.run ?? '');
    expect(steps.filter((step) => `${step.run ?? ''} ${step['working-directory'] ?? ''}`.includes('core'))).toEqual([]);
    for (const command of ['npm ci', 'npm run build', 'npm run lint', 'npm run typecheck', 'npm test', 'npm run check:skills']) {
      expect(runs, command).toContain(command);
    }
    // The root scripts reach every workspace, so a package without a script is skipped, not an error.
    const scripts = (JSON.parse(text('package.json')) as { scripts?: Record<string, string> }).scripts ?? {};
    for (const name of ['build', 'test', 'typecheck', 'check:skills']) {
      expect(scripts[name], name).toMatch(/--workspaces\b/);
      expect(scripts[name], name).toMatch(/--if-present\b/);
    }
    expect(coreManifest().name, `${CORE}/package.json`).toBe(CORE_NAME);
  });
});

// --- AC9 -------------------------------------------------------------------------------------------------------------

/** Paths the move removed: no tooling doc may still send a reader there. */
const OLD_ENGINE_PATH = /packages\/dev\/src\/(core|lib|checks)\b/;

describe('core package — repo tooling and docs (AC9)', () => {
  it.skipIf(!PRIVATE)('AC9: CLAUDE.md shows packages/core in the repo layout and names no path the move removed', () => {
    const claude = text('CLAUDE.md');
    expect(claude).toMatch(/packages\/core\//);
    expect(claude).toContain(CORE_NAME);
    expect(claude).not.toMatch(OLD_ENGINE_PATH);
  });

  it.skipIf(!PRIVATE)('AC9: structure.md places logic, schemas, I/O helpers and checks in packages/core/src, the edition in packages/dev/src', () => {
    const rows = text('docs/dev/knowledge/structure.md')
      .split('\n')
      .filter((line) => line.startsWith('|'));
    const pathOf = (label: RegExp): string => rows.find((row) => label.test(row.split('|')[1] ?? ''))?.split('|')[2] ?? '';
    for (const label of [/logic without terminal output/, /zod schemas/, /terminal I\/O helpers/, /repo checks/]) {
      expect(pathOf(label), String(label)).toContain(`${CORE}/src/`);
      expect(pathOf(label), String(label)).not.toMatch(OLD_ENGINE_PATH);
    }
    expect(pathOf(/CLI entry/)).toContain(`${DEV}/src/cli.ts`);
    expect(pathOf(/one CLI command/)).toContain(`${CORE}/src/commands/`);
    expect(text('docs/dev/knowledge/structure.md')).not.toMatch(OLD_ENGINE_PATH);
  });

  it.skipIf(!PRIVATE)('AC9: every path structure.md gives for packages/core exists', () => {
    const cells = text('docs/dev/knowledge/structure.md')
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .flatMap((row) => [...(row.split('|')[2] ?? '').matchAll(/`(packages\/core\/[^`<]*)/g)].map((m) => (m[1] ?? '').replace(/\/$/, '')));
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.filter((rel) => !hasRootFile(rel))).toEqual([]);
  });

  it.skipIf(!PRIVATE)('AC9: the node-ts and npm-release skills follow the two packages (no old engine path; core is named as not published)', () => {
    const nodeTs = text('.claude/skills/node-ts/SKILL.md');
    const release = text('.claude/skills/npm-release/SKILL.md');
    expect(nodeTs).not.toBe('');
    expect(nodeTs).not.toMatch(OLD_ENGINE_PATH);
    expect(release).not.toMatch(OLD_ENGINE_PATH);
    expect(release).toMatch(/@maestrokit\/core|packages\/core/);
    // Still one published manifest.
    expect(release).toContain(`${DEV}/package.json`);
  });

  it('AC9: the root README packages table has a packages/core row: internal, no npm link', () => {
    const rows = text('README.md')
      .split('\n')
      .filter((line) => line.startsWith('|'));
    const core = rows.filter((row) => row.includes('`packages/core`'));
    expect(core).toHaveLength(1);
    expect(core[0]).toContain(CORE_NAME);
    expect(core[0]).not.toContain('npmjs.com');
    expect(core[0]).toMatch(/internal/i);
    // The published package keeps its row and its npm link.
    const dev = rows.filter((row) => row.includes('`packages/dev`'));
    expect(dev).toHaveLength(1);
    expect(dev[0]).toContain('https://www.npmjs.com/package/maestrokit');
  });
});
