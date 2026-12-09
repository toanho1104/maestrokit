import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, rename, symlink } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { execa } from 'execa';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { gitStatus } from '../helpers/git.js';
import { PACKAGE_ROOT, repoPath, WORKSPACE_ROOT } from '../helpers/repo-root.js';
import { CLI_PATH, runCli } from '../helpers/run-cli.js';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { makeTempDir, readJson, removeDir, snapshotTree } from '../helpers/temp.js';

// The engine lives in packages/core and is bundled into the `maestrokit` build (AC3): the packed tarball must run
// in a project that has no workspace around it. AC9: `where` at the repository root follows imports across the two
// packages. Needs the build (`npm run build`), like every CLI test.
//
// The install is reproduced without the registry: the tarball of `npm pack` is unpacked into
// <temp>/app/node_modules/maestrokit and ONLY the packages named in its `dependencies` are linked next to it (from the
// root node_modules). A module the bundle imports that is not a declared dependency — `@maestrokit/core` included —
// cannot be resolved there, exactly as after `npm install maestrokit` in an empty project.

const CORE_NAME = '@maestrokit/core';

interface Manifest {
  name?: string;
  version?: string;
  bin?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

/** Runs npm portably: through npm's own JS entry when npm started the tests, else via the shell on Windows. */
async function npm(args: readonly string[], cwd: string): Promise<{ exitCode: number | undefined; stdout: string; stderr: string }> {
  const cli = process.env.npm_execpath;
  const r =
    cli && /\.(c?js|mjs)$/.test(cli)
      ? await execa(process.execPath, [cli, ...args], { cwd, reject: false })
      : await execa('npm', [...args], { cwd, reject: false, shell: process.platform === 'win32' });
  return { exitCode: r.exitCode, stdout: String(r.stdout), stderr: String(r.stderr) };
}

interface Installed {
  /** temp root (removed in afterAll) */
  root: string;
  /** <temp>/app/node_modules/maestrokit */
  dir: string;
  manifest: Manifest;
  /** the bin of the installed package */
  cli: string;
}

/** Packs packages/dev (no scripts: the build is already there) and "installs" the tarball into an empty temp project. */
async function installTarball(): Promise<Installed> {
  if (!existsSync(CLI_PATH)) throw new Error(`${CLI_PATH} not found: run "npm run build" before the CLI tests`);
  const root = await makeTempDir('mk-packed-');
  const packDir = path.join(root, 'pack');
  const modules = path.join(root, 'app', 'node_modules');
  await mkdir(packDir, { recursive: true });
  await mkdir(modules, { recursive: true });

  const packed = await npm(['pack', '--json', '--ignore-scripts', '--pack-destination', packDir], PACKAGE_ROOT);
  expect(packed.exitCode, packed.stderr).toBe(0);
  const tarballs = readdirSync(packDir).filter((name) => name.endsWith('.tgz'));
  expect(tarballs).toHaveLength(1);
  const extracted = await execa('tar', ['-xzf', tarballs[0] ?? '', '-C', '.'], { cwd: packDir, reject: false });
  expect(extracted.exitCode, String(extracted.stderr)).toBe(0);
  const dir = path.join(modules, 'maestrokit');
  await rename(path.join(packDir, 'package'), dir);

  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as Manifest;
  for (const name of Object.keys(manifest.dependencies ?? {})) {
    const source = repoPath(`node_modules/${name}`);
    expect(existsSync(source), `node_modules/${name}`).toBe(true);
    const link = path.join(modules, ...name.split('/'));
    await mkdir(path.dirname(link), { recursive: true });
    await symlink(source, link, 'junction');
  }
  return { root, dir, manifest, cli: path.join(dir, ...(manifest.bin?.maestrokit ?? 'dist/cli.js').split('/')) };
}

async function runInstalled(p: Installed, args: readonly string[], cwd: string, env: Record<string, string> = {}) {
  const r = await execa(process.execPath, [p.cli, ...args], {
    cwd,
    env: { NO_COLOR: '1', CI: '1', ...env },
    reject: false,
    stdin: 'ignore',
    timeout: 30_000,
  });
  return { exitCode: r.exitCode, stdout: String(r.stdout), stderr: String(r.stderr) };
}

/** Bare module specifiers of the built files (static, dynamic and re-export imports). */
function bareImports(dir: string): { file: string; specifier: string }[] {
  const out: { file: string; specifier: string }[] = [];
  const patterns = [
    /\b(?:import|export)\s*(?:[^'"`;]*?\bfrom\s*)?['"]([^'"\n]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g,
  ];
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (!/\.(js|mjs|cjs)$/.test(name)) continue;
    const source = readFileSync(path.join(dir, name), 'utf8');
    for (const pattern of patterns) {
      for (const m of source.matchAll(pattern)) {
        const specifier = m[1] ?? '';
        if (specifier !== '' && !specifier.startsWith('.') && !specifier.startsWith('/')) out.push({ file: name, specifier });
      }
    }
  }
  return out;
}
const packageOf = (specifier: string): string => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
const isBuiltin = (specifier: string): boolean => specifier.startsWith('node:') || builtinModules.includes(packageOf(specifier));

// `tar` unpacks the tarball (Linux CI and the developer's machine), as in the sync-public tests.
describe.skipIf(process.platform === 'win32')('core package — the packed maestrokit runs without the workspace (AC3)', () => {
  let installed: Installed;
  const cleanup: string[] = [];
  beforeAll(async () => {
    installed = await installTarball();
  }, 120_000);
  afterAll(async () => {
    await removeDir(installed.root);
  });
  afterEach(async () => {
    for (const dir of cleanup.splice(0)) await removeDir(dir);
  });
  async function project(): Promise<{ s: ProjectSetup; env: Record<string, string> }> {
    const s = await setupProject('bare');
    const home = await makeTempDir('mk-home-');
    cleanup.push(s.root, home);
    return { s, env: { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root } };
  }

  it('AC3: the tarball is installed outside the workspace and carries no trace of the core package', () => {
    expect(path.relative(WORKSPACE_ROOT, installed.dir).startsWith('..')).toBe(true);
    expect(installed.manifest.name).toBe('maestrokit');
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'] as const) {
      expect(Object.keys(installed.manifest[field] ?? {}), field).not.toContain(CORE_NAME);
    }
    expect(existsSync(path.join(installed.dir, 'node_modules'))).toBe(false);
    expect(existsSync(path.join(installed.dir, 'packages'))).toBe(false);
    expect(readdirSync(path.join(installed.dir, 'dist')).sort()).toContain('main.js');
  });

  it('AC3: the bundle imports only Node built-ins and declared dependencies, never @maestrokit/core', () => {
    const bare = bareImports(path.join(installed.dir, 'dist'));
    const declared = Object.keys(installed.manifest.dependencies ?? {});
    expect(bare.length).toBeGreaterThan(0);
    expect(bare.filter((i) => packageOf(i.specifier) === CORE_NAME)).toEqual([]);
    // `typescript` is loaded from the user's project when it has one (optional, never shipped).
    const undeclared = bare.filter((i) => !isBuiltin(i.specifier) && !declared.includes(packageOf(i.specifier)) && packageOf(i.specifier) !== 'typescript');
    expect(undeclared).toEqual([]);
  });

  it('AC3/AC4: the installed maestrokit --version prints the version of its own package.json', async () => {
    const cwd = await makeTempDir('mk-packed-cwd-');
    cleanup.push(cwd);
    const r = await runInstalled(installed, ['--version'], cwd);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(installed.manifest.version);
    expect(r.stderr).toBe('');
  });

  it('AC3/AC4: the installed maestrokit init installs, in a git repo, exactly what the workspace build installs', async () => {
    const fromTarball = await project();
    const fromWorkspace = await project();

    const packed = await runInstalled(installed, ['init'], fromTarball.s.projectDir, fromTarball.env);
    const local = await runCli(['init'], { cwd: fromWorkspace.s.projectDir, env: fromWorkspace.env });

    expect(packed.exitCode, packed.stderr).toBe(0);
    expect(local.exitCode, local.stderr).toBe(0);
    expect(packed.stdout).toBe(local.stdout);
    expect(packed.stderr).toBe(local.stderr);
    // The content root is the installed package: same files, same bytes as from packages/dev. The install record
    // holds the time of the run, so it is compared field by field without `installedAt`.
    const RECORD = '.maestrokit/install.json';
    const files = async (dir: string): Promise<[string, string][]> => [...(await snapshotTree(dir))].filter(([rel]) => rel !== RECORD);
    const record = async (dir: string): Promise<Record<string, unknown>> => {
      const data = await readJson<Record<string, unknown>>(path.join(dir, ...RECORD.split('/')));
      expect(typeof data.installedAt).toBe('string');
      return { ...data, installedAt: '' };
    };
    const tree = await files(fromTarball.s.projectDir);
    expect(tree.length).toBeGreaterThan(5);
    expect(tree).toEqual(await files(fromWorkspace.s.projectDir));
    const installedRecord = await record(fromTarball.s.projectDir);
    expect(installedRecord).toEqual(await record(fromWorkspace.s.projectDir));
    expect(installedRecord.packageVersion).toBe(installed.manifest.version);
    expect(await gitStatus(fromTarball.s.projectDir)).toEqual(await gitStatus(fromWorkspace.s.projectDir));
  });

  it('AC3: the installed maestrokit runs an engine-only command (map) on a project', async () => {
    const { s, env } = await project();
    const r = await runInstalled(installed, ['map', '--json'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(typeof (JSON.parse(r.stdout) as { files?: unknown }).files).toBe('number');
  });
});

describe('core package — map / where across the two packages (AC9)', () => {
  const cleanup: string[] = [];
  afterEach(async () => {
    for (const dir of cleanup.splice(0)) await removeDir(dir);
  });
  interface Where {
    name: string;
    definitions: { file: string; kind: string }[];
    importers: string[];
  }
  /** `where <name>` at the repository root, with the map written to a temp knowledge folder (the repo is not touched). */
  async function where(name: string): Promise<Where> {
    const knowledge = await makeTempDir('mk-where-');
    cleanup.push(knowledge);
    const r = await runCli(['where', name, '--knowledge', knowledge, '--json'], { cwd: WORKSPACE_ROOT, timeoutMs: 120_000 });
    expect(r.exitCode, r.stderr).toBe(0);
    return JSON.parse(r.stdout) as Where;
  }

  it.each([
    ['buildMap', 'code-map.ts', 'packages/core/src/commands/map.ts'],
    ['MaestroError', 'errors.ts', 'packages/core/src/main.ts'],
  ])(
    'AC9: where %s → defined in packages/core/src (…%s), imported by %s',
    async (name, suffix, importer) => {
      const found = await where(name);
      const inCore = found.definitions.filter((d) => d.file.startsWith('packages/core/src/') && d.file.endsWith(suffix));
      expect(inCore, JSON.stringify(found.definitions)).toHaveLength(1);
      expect(found.importers).toContain(importer);
    },
    120_000,
  );
});
