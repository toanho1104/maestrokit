import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execa } from 'execa';
import semver from 'semver';
import { parse } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { hasRootFile, packagePath, repoPath } from '../helpers/repo-root.js';

// Monorepo layout (AC1, AC2, AC5–AC9): the repo is an npm workspace, today's tool lives in packages/dev.
// AC3 (same package) is in monorepo-pack.test.ts; AC4, AC10 and AC11 are checked by commands.
// Repo-level files are read through helpers/repo-root.ts; private-repo files are skipped in the public copy.

const PKG = 'packages/dev';
/** The private repo holds CLAUDE.md, docs/, .claude/ and the sync script; the public copy does not. */
const PRIVATE = hasRootFile('CLAUDE.md');
const SYNC_SCRIPT = 'scripts/sync-public.mjs';

interface Manifest {
  name?: string;
  version?: string;
  private?: boolean;
  type?: string;
  workspaces?: unknown;
  bin?: unknown;
  files?: unknown;
  exports?: unknown;
  engines?: unknown;
  repository?: { type?: string; url?: string; directory?: string };
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const text = async (file: string): Promise<string> => (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
const json = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, 'utf8')) as T;
/** A manifest, or `{}` when the file is not there yet (the assertions then say what is missing). */
const manifest = async (file: string): Promise<Manifest> => (existsSync(file) ? json<Manifest>(file) : {});
const rootManifest = (): Promise<Manifest> => manifest(repoPath('package.json'));
const devManifest = (): Promise<Manifest> => manifest(packagePath('package.json'));
const mdFiles = (dir: string): string[] =>
  existsSync(repoPath(dir))
    ? readdirSync(repoPath(dir))
        .filter((f) => f.endsWith('.md'))
        .map((f) => `${dir}/${f}`)
    : [];
const skillFiles = (dir: string): string[] =>
  existsSync(repoPath(dir))
    ? readdirSync(repoPath(dir))
        .map((name) => `${dir}/${name}/SKILL.md`)
        .filter((rel) => hasRootFile(rel))
    : [];

// The dependencies by name (ranges move with normal upgrades and are not pinned here): what the CLI needs at run
// time belongs to the package, the build / lint / test tooling to the workspace root.
const RUNTIME = ['@clack/prompts', 'commander', 'execa', 'semver', 'tinyglobby', 'yaml', 'zod'];
const TOOLING = [
  '@changesets/cli',
  '@commitlint/cli',
  '@commitlint/config-conventional',
  '@eslint/js',
  '@types/node',
  '@types/semver',
  'eslint',
  'eslint-config-prettier',
  'prettier',
  'tsup',
  'tsx',
  'typescript',
  'typescript-eslint',
  'vite',
  'vitest',
];

describe('monorepo layout — root workspace manifest (AC1)', () => {
  it('AC1: the root package.json is a private npm workspace over packages/*, with no bin and no files', async () => {
    const root = await rootManifest();
    expect(root.private).toBe(true);
    expect(root.workspaces).toEqual(['packages/*']);
    expect(root.bin).toBeUndefined();
    expect(root.files).toBeUndefined();
    expect(root.name).not.toBe('maestrokit');
  });

  it('AC1: one package-lock.json, at the root, that links packages/dev as the maestrokit workspace', async () => {
    interface Lock {
      packages?: Record<
        string,
        {
          name?: string;
          version?: string;
          link?: boolean;
          resolved?: string;
          workspaces?: unknown;
          dependencies?: unknown;
        }
      >;
    }
    expect(existsSync(packagePath('package-lock.json')), `${PKG}/package-lock.json`).toBe(false);
    const lock = await json<Lock>(repoPath('package-lock.json'));
    const dev = await devManifest();
    expect(lock.packages?.['']?.workspaces).toEqual(['packages/*']);
    expect(lock.packages?.[PKG]?.name).toBe('maestrokit');
    expect(lock.packages?.[PKG]?.version).toBe(dev.version);
    expect(lock.packages?.[PKG]?.dependencies).toEqual(dev.dependencies);
    expect(lock.packages?.['node_modules/maestrokit']).toMatchObject({ resolved: PKG, link: true });
  });

  it('AC1: runtime dependencies are in packages/dev, tooling at the root, no runtime dependency at the root', async () => {
    const root = await rootManifest();
    const dev = await devManifest();
    expect(Object.keys(dev.dependencies ?? {}).sort()).toEqual([...RUNTIME].sort());
    expect(root.dependencies ?? {}).toEqual({});
    for (const m of [root, dev]) {
      expect(m.peerDependencies ?? {}).toEqual({});
      expect(m.optionalDependencies ?? {}).toEqual({});
    }
    expect(Object.keys(root.devDependencies ?? {}).sort()).toEqual([...TOOLING].sort());
    // Nothing is both tooling and runtime; a tool the package also lists keeps the root's range.
    expect(RUNTIME.filter((name) => root.devDependencies?.[name] !== undefined)).toEqual([]);
    for (const [name, range] of Object.entries(dev.devDependencies ?? {})) {
      expect(root.devDependencies?.[name], name).toBe(range);
    }
    for (const [name, range] of Object.entries({ ...root.devDependencies, ...dev.dependencies })) {
      expect(range.trim(), name).not.toBe('');
    }
  });
});

describe('monorepo layout — packages/dev holds the package (AC2)', () => {
  it('AC2: packages/dev/package.json is maestrokit with the same bin, exports, files and engines, and names its directory', async () => {
    const dev = await devManifest();
    expect(dev.name).toBe('maestrokit');
    // The version before the move; later releases only go up.
    expect(semver.valid(dev.version ?? ''), String(dev.version)).not.toBeNull();
    expect(semver.gte(dev.version ?? '0.0.0', '0.1.0-beta.2')).toBe(true);
    expect(dev.type).toBe('module');
    expect(dev.bin).toEqual({ maestrokit: 'dist/cli.js' });
    expect(dev.exports).toEqual({ './package.json': './package.json' });
    expect(dev.files).toEqual(['dist/', 'commands/', 'agents/', 'shared/', 'rules/', 'tech/', 'THIRD_PARTY.md']);
    expect(dev.engines).toEqual({ node: '>=22.12' });
    expect(dev.repository).toEqual({
      type: 'git',
      url: 'git+https://github.com/toanho1104/maestrokit.git',
      directory: PKG,
    });
  });

  it('AC2: the code, tests, fixtures, product content, package docs and build configs are under packages/dev', () => {
    const expected = [
      'src/cli.ts',
      'test/repo',
      'test/helpers/repo-root.ts',
      'fixtures/minimal',
      'commands/mk-feat.md',
      'agents/tester/mk-tester.md',
      'shared/mk-plan/SKILL.md',
      'rules/mk-rules.md',
      'tech/frameworks',
      'scripts/check-skill-versions.ts',
      'README.md',
      'CHANGELOG.md',
      'THIRD_PARTY.md',
      'LICENSE',
      'tsup.config.ts',
      'vitest.config.ts',
      'tsconfig.json',
    ];
    expect(expected.filter((rel) => !existsSync(packagePath(rel)))).toEqual([]);
  });

  it('AC2: none of the package folders stays at the root', () => {
    const moved = [
      'src',
      'test',
      'fixtures',
      'commands',
      'agents',
      'shared',
      'rules',
      'tech',
      'scripts/check-skill-versions.ts',
    ];
    // Guard: the package folders exist somewhere, so "not at the root" cannot pass on an empty tree.
    expect(existsSync(packagePath('src'))).toBe(true);
    expect(moved.filter((rel) => hasRootFile(rel))).toEqual([]);
  });
});

describe('monorepo layout — the root keeps the repo-wide files (AC5)', () => {
  it('AC5: changesets, workflows, lint / format / commitlint config, .gitignore and a LICENSE are at the root', async () => {
    const kept = [
      '.changeset/config.json',
      '.github/workflows/ci.yml',
      '.gitignore',
      '.prettierrc.json',
      '.prettierignore',
      'eslint.config.js',
      'commitlint.config.js',
      'README.md',
      'LICENSE',
    ];
    expect(kept.filter((rel) => !hasRootFile(rel))).toEqual([]);
    for (const rel of kept)
      expect(existsSync(packagePath(rel)) && rel !== 'README.md' && rel !== 'LICENSE', `${PKG}/${rel}`).toBe(false);
    expect(await text(repoPath('LICENSE'))).toContain('MIT License');
  });

  it.skipIf(!PRIVATE)('AC5: the private repo keeps .claude/, docs/, CLAUDE.md and the public sync at the root', () => {
    const kept = [
      '.claude/settings.json',
      '.claude/hooks/flow-guard.mjs',
      'docs/notes/index.md',
      'docs/dev/plan.md',
      'CLAUDE.md',
      SYNC_SCRIPT,
      '.github/workflows/sync-public.yml',
    ];
    expect(kept.filter((rel) => !hasRootFile(rel))).toEqual([]);
    expect(
      ['.claude', 'docs', 'CLAUDE.md', '.github', '.changeset'].filter((rel) => existsSync(packagePath(rel))),
    ).toEqual([]);
  });

  it('AC5: changesets still release maestrokit — it is a workspace package, not ignored, and every pending changeset names one', async () => {
    const packagesDir = repoPath('packages');
    const names: string[] = [];
    for (const dir of existsSync(packagesDir) ? readdirSync(packagesDir) : []) {
      const name = (await manifest(path.join(packagesDir, dir, 'package.json'))).name;
      if (name !== undefined) names.push(name);
    }
    expect(names).toContain('maestrokit');
    const config = await json<{ ignore?: string[]; baseBranch?: string; access?: string }>(
      repoPath('.changeset/config.json'),
    );
    expect(config.ignore ?? []).toEqual([]);
    expect(config.baseBranch).toBe('dev');
    expect(config.access).toBe('public');
    if (hasRootFile('.changeset/pre.json')) {
      expect(await json<{ mode?: string; tag?: string }>(repoPath('.changeset/pre.json'))).toMatchObject({
        mode: 'pre',
        tag: 'beta',
      });
    }
    const unknown: string[] = [];
    for (const rel of mdFiles('.changeset').filter((f) => !f.endsWith('/README.md'))) {
      const front = /^---\n([\s\S]*?)\n---/.exec(await text(repoPath(rel)))?.[1] ?? '';
      for (const name of Object.keys((parse(front) as Record<string, string> | null) ?? {})) {
        if (!names.includes(name)) unknown.push(`${rel}: ${name}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it('AC5: the root README is short and public: the packages table and a link to packages/dev/README.md', async () => {
    const readme = await text(repoPath('README.md'));
    const lines = readme.split('\n');
    expect(lines.length).toBeLessThan(80);
    expect(lines[0]).toMatch(/^# /);
    expect(lines.some((l) => l.trim().startsWith('|') && l.includes(PKG) && l.includes('maestrokit'))).toBe(true);
    expect(readme).toMatch(/\]\((\.\/)?packages\/dev\/README\.md\)/);
    // Public-readable: English, no internal IDs, no private repo name.
    expect(readme).not.toMatch(/\b[PDQ]\d{1,3}\b/);
    expect(readme).not.toContain('maestrokit-dev');
    expect(readme).not.toMatch(/[àáâãèéêìíòóôõùúýĂăĐđĨĩŨũƠơƯưẠ-ỹ]/u);
  });
});

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  'working-directory'?: string;
}
interface Job {
  strategy?: { matrix?: Record<string, unknown>; 'fail-fast'?: boolean };
  defaults?: { run?: { 'working-directory'?: string } };
  steps?: Step[];
}
interface Workflow {
  on?: Record<string, { branches?: string[] } | null>;
  jobs?: Record<string, Job>;
}
const workflow = async (): Promise<Workflow> => parse(await text(repoPath('.github/workflows/ci.yml'))) as Workflow;
/** Every shell line of a workflow, with the folder (POSIX, relative to the repo root) it runs in. */
function runLines(wf: Workflow): { job: string; dir: string; line: string }[] {
  const out: { job: string; dir: string; line: string }[] = [];
  for (const [job, def] of Object.entries(wf.jobs ?? {})) {
    for (const step of def.steps ?? []) {
      const dir = path.posix.normalize(step['working-directory'] ?? def.defaults?.run?.['working-directory'] ?? '.');
      for (const line of (step.run ?? '').split('\n'))
        if (line.trim() !== '') out.push({ job, dir, line: line.trim() });
    }
  }
  return out;
}

describe('monorepo layout — CI (AC6)', () => {
  it('AC6: the same jobs and matrix — test on {ubuntu, macos, windows} × Node {22, 24, 26}, and checks once', async () => {
    const wf = await workflow();
    expect(Object.keys(wf.jobs ?? {}).sort()).toEqual(['checks', 'test']);
    const matrix = wf.jobs?.test?.strategy?.matrix ?? {};
    expect([...((matrix.os as string[] | undefined) ?? [])].sort()).toEqual([
      'macos-latest',
      'ubuntu-latest',
      'windows-latest',
    ]);
    expect(((matrix.node as unknown[] | undefined) ?? []).map(String).sort()).toEqual(['22', '24', '26']);
    expect(wf.jobs?.checks?.strategy?.matrix).toBeUndefined();
    expect([...(wf.on?.push?.branches ?? [])].sort()).toEqual(['dev', 'main']);
    expect([...(wf.on?.pull_request?.branches ?? [])].sort()).toEqual(['dev', 'main']);
  });

  it('AC6: the install is at the root and every npm script a job runs exists where it runs', async () => {
    const lines = runLines(await workflow());
    const installs = lines.filter((l) => /\bnpm ci\b/.test(l.line));
    expect(installs.map((l) => l.job).sort()).toEqual(['checks', 'test']);
    expect(installs.filter((l) => l.dir !== '.')).toEqual([]);
    expect((await rootManifest()).workspaces, 'root workspaces').toEqual(['packages/*']);
    const missing: string[] = [];
    const seen: string[] = [];
    for (const l of lines) {
      const script = /\bnpm (?:run (\S+)|(test)\b)/.exec(l.line);
      if (script === null) continue;
      const name = script[1] ?? script[2] ?? '';
      const inPackage = l.dir !== '.' || /\s(-w|--workspace|-ws|--workspaces)\b/.test(l.line);
      const scripts = (await manifest(repoPath(`${inPackage ? PKG : '.'}/package.json`))).scripts ?? {};
      seen.push(`${l.job}:${name}`);
      if (scripts[name] === undefined) missing.push(`${l.job}: ${l.line}`);
    }
    expect(missing).toEqual([]);
    for (const needed of [
      'test:build',
      'test:lint',
      'test:typecheck',
      'test:test',
      'checks:check:skills',
      'checks:build',
    ]) {
      expect(seen, needed).toContain(needed);
    }
  });

  it('AC6: the old-Node guard runs the CLI built in packages/dev', async () => {
    const calls = runLines(await workflow())
      .map((l) => ({ ...l, file: /[\w./-]*dist\/cli\.js/.exec(l.line)?.[0] }))
      .filter((l) => l.file !== undefined);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.map((l) => l.job)).toEqual(calls.map(() => 'checks'));
    expect(calls.map((l) => path.posix.normalize(path.posix.join(l.dir, l.file ?? '')))).toEqual(
      calls.map(() => `${PKG}/dist/cli.js`),
    );
    expect(calls.some((l) => /dist\/cli\.js init\b/.test(l.line))).toBe(true);
  });
});

// --- public sync ---------------------------------------------------------------------------------------------

interface SyncTag {
  tag: string;
  version: string;
  sha: string;
  notes: string;
}
interface SyncModule {
  PUBLIC_PATHS: string[];
  sync: (options: { src: string; pub: string; dryRun?: boolean; log?: (line: string) => void }) => SyncTag[];
}
const syncModule = async (): Promise<SyncModule> =>
  (await import(pathToFileURL(repoPath(SYNC_SCRIPT)).href)) as SyncModule;
const isPublic = (paths: readonly string[], file: string): boolean =>
  paths.some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p));

const GIT = ['-c', 'user.name=maestrokit-test', '-c', 'user.email=test@example.invalid', '-c', 'core.autocrlf=false'];
const git = async (cwd: string, args: readonly string[], date?: string): Promise<string> =>
  (
    await execa('git', [...GIT, ...args], {
      cwd,
      ...(date === undefined ? {} : { env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }),
    })
  ).stdout;
async function initRepo(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await git(dir, ['init', '-q', '-b', 'main']);
  // The script commits and tags with its own git calls: signing is switched off in the repo itself.
  await git(dir, ['config', 'commit.gpgsign', 'false']);
  await git(dir, ['config', 'tag.gpgsign', 'false']);
}
async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, ...rel.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}
const devPackage = (version: string): string => `${JSON.stringify({ name: 'maestrokit', version }, null, 2)}\n`;

/** A private repo in the monorepo layout (one commit) next to an empty public clone. */
async function syncFixture(tmp: string): Promise<{ src: string; pub: string }> {
  const src = path.join(tmp, 'private');
  const pub = path.join(tmp, 'public');
  await initRepo(src);
  await initRepo(pub);
  await write(
    src,
    'package.json',
    `${JSON.stringify({ name: 'workspace-root', private: true, workspaces: ['packages/*'] }, null, 2)}\n`,
  );
  await write(src, 'README.md', '# repo\n');
  await write(src, `${PKG}/package.json`, devPackage('1.2.3'));
  await write(src, `${PKG}/CHANGELOG.md`, '# maestrokit\n\n## 1.2.3\n\n- first notes\n');
  await write(src, `${PKG}/src/cli.ts`, 'export {};\n');
  await write(src, `${PKG}/commands/mk-feat.md`, 'feat\n');
  await write(src, 'docs/notes/index.md', 'internal\n');
  await write(src, 'CLAUDE.md', 'internal\n');
  await write(src, '.claude/settings.json', '{}\n');
  await write(src, SYNC_SCRIPT, '// internal\n');
  await write(src, '.github/workflows/sync-public.yml', 'name: internal\n');
  await git(src, ['add', '-A']);
  await git(src, ['commit', '-q', '-m', 'feat: first'], '2026-01-01T00:00:00Z');
  return { src, pub };
}

// The script is private-repo only, and unpacks with `tar` (it runs on Linux CI and the developer's machine).
describe.skipIf(!hasRootFile(SYNC_SCRIPT))('monorepo layout — public sync (AC7)', () => {
  let tmp = '';
  afterEach(async () => {
    if (tmp !== '') await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    tmp = '';
  });
  const makeTmp = async (): Promise<string> =>
    (tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mk-sync-'))));

  it('AC7: the allowlist covers the root workspace files and everything under packages/dev', async () => {
    const { PUBLIC_PATHS } = await syncModule();
    const product = [
      'package.json',
      'package-lock.json',
      'README.md',
      'LICENSE',
      '.gitignore',
      '.changeset/config.json',
      '.github/workflows/ci.yml',
      'eslint.config.js',
      `${PKG}/package.json`,
      `${PKG}/README.md`,
      `${PKG}/CHANGELOG.md`,
      `${PKG}/src/cli.ts`,
      `${PKG}/test/repo/monorepo-layout.test.ts`,
      `${PKG}/fixtures/minimal/bare/package.json`,
      `${PKG}/commands/mk-feat.md`,
      `${PKG}/tech/frameworks/flutter/flutter-core/SKILL.md`,
      `${PKG}/scripts/check-skill-versions.ts`,
      `${PKG}/tsup.config.ts`,
    ];
    expect(product.filter((file) => !isPublic(PUBLIC_PATHS, file))).toEqual([]);
  });

  it('AC7: the allowlist never holds docs/, .claude/, CLAUDE.md, the sync script or its workflow, nor a path that is gone', async () => {
    const { PUBLIC_PATHS } = await syncModule();
    const internal = [
      'docs/notes/index.md',
      'docs/dev/plan.md',
      '.claude/settings.json',
      'CLAUDE.md',
      SYNC_SCRIPT,
      '.github/workflows/sync-public.yml',
      '.github/public-messages.json',
    ];
    expect(internal.filter((file) => isPublic(PUBLIC_PATHS, file))).toEqual([]);
    expect(
      PUBLIC_PATHS.filter((p) =>
        ['src/', 'test/', 'fixtures/', 'agents/', 'commands/', 'rules/', 'shared/', 'tech/'].includes(p),
      ),
    ).toEqual([]);
    expect(PUBLIC_PATHS.some((p) => p.startsWith(PKG))).toBe(true);
  });

  it.skipIf(process.platform === 'win32')(
    'AC7: --dry-run on an empty clone exports the layout, commits nothing and tags the packages/dev version',
    async () => {
      const { src, pub } = await syncFixture(await makeTmp());
      const { sync } = await syncModule();
      const log: string[] = [];

      const tags = sync({ src, pub, dryRun: true, log: (line) => log.push(line) });

      expect(tags.map((t) => ({ tag: t.tag, version: t.version, notes: t.notes }))).toEqual([
        { tag: 'v1.2.3', version: '1.2.3', notes: '- first notes' },
      ]);
      const exported = [
        'package.json',
        'README.md',
        `${PKG}/package.json`,
        `${PKG}/CHANGELOG.md`,
        `${PKG}/src/cli.ts`,
        `${PKG}/commands/mk-feat.md`,
      ];
      expect(exported.filter((rel) => !existsSync(path.join(pub, ...rel.split('/'))))).toEqual([]);
      const internal = ['docs', 'CLAUDE.md', '.claude', 'scripts', '.github/workflows/sync-public.yml'];
      expect(internal.filter((rel) => existsSync(path.join(pub, ...rel.split('/'))))).toEqual([]);
      const head = await execa('git', ['rev-parse', '--verify', '-q', 'HEAD'], { cwd: pub, reject: false });
      expect(head.exitCode).not.toBe(0);
      expect(await git(pub, ['tag', '--list'])).toBe('');
    },
  );

  it.skipIf(process.platform === 'win32')(
    'AC7: a later run skips internal-only commits and tags a release from packages/dev/package.json',
    async () => {
      const { src, pub } = await syncFixture(await makeTmp());
      const { sync } = await syncModule();
      sync({ src, pub, log: () => undefined });
      expect(await git(pub, ['tag', '--list'])).toBe('v1.2.3');
      await write(src, 'docs/notes/index.md', 'internal, changed\n');
      await git(src, ['add', '-A']);
      await git(src, ['commit', '-q', '-m', 'docs: internal note'], '2026-01-02T00:00:00Z');
      await write(src, `${PKG}/package.json`, devPackage('1.2.4'));
      await write(
        src,
        `${PKG}/CHANGELOG.md`,
        '# maestrokit\n\n## 1.2.4\n\n- second notes\n\n## 1.2.3\n\n- first notes\n',
      );
      await git(src, ['add', '-A']);
      await git(src, ['commit', '-q', '-m', 'chore(release): 1.2.4'], '2026-01-03T00:00:00Z');
      const log: string[] = [];

      const tags = sync({ src, pub, dryRun: true, log: (line) => log.push(line) });

      expect(tags.map((t) => ({ tag: t.tag, version: t.version, notes: t.notes }))).toEqual([
        { tag: 'v1.2.4', version: '1.2.4', notes: '- second notes' },
      ]);
      expect(log.filter((l) => l.includes('internal only'))).toHaveLength(1);
      expect(log.some((l) => l.startsWith('copy ') && l.includes('chore(release): 1.2.4'))).toBe(true);
      // Dry run: the public history and tags are unchanged.
      expect((await git(pub, ['rev-list', '--count', 'HEAD'])).trim()).toBe('1');
      expect(await git(pub, ['tag', '--list'])).toBe('v1.2.3');
    },
  );
});

// --- release scripts ------------------------------------------------------------------------------------------

const RELEASE_DIR = 'docs/dev/release';
const PUBLISH_SCRIPTS = ['publish-beta.sh', 'publish-beta-private.sh'];
/**
 * The command lines of a shell script, each with whether it runs for packages/dev: after a top-level
 * `cd …/packages/dev`, in a `(cd …/packages/dev && …)` group, or with a path or workspace flag that names it.
 */
function shellLines(script: string): { line: string; inPackage: boolean }[] {
  const out: { line: string; inPackage: boolean }[] = [];
  let cwdIsPackage = false;
  for (const raw of script.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const cd = /^cd\s+(\S+)\s*$/.exec(line);
    if (cd !== null) cwdIsPackage = (cd[1] ?? '').replace(/["']/g, '').replace(/\/$/, '').endsWith(PKG);
    const named = line.includes(PKG) || /(?:\s-w|--workspace)[= ]\S*maestrokit/.test(line);
    out.push({ line, inPackage: cwdIsPackage || named });
  }
  return out;
}
const releaseScript = (name: string): Promise<string> => text(repoPath(`${RELEASE_DIR}/${name}`));

// Private-repo only (docs/ is not in the public copy).
describe.skipIf(!hasRootFile(RELEASE_DIR))('monorepo layout — release scripts (AC8)', () => {
  // `bash` on a Windows runner may be the WSL launcher, which cannot read these paths.
  it.skipIf(process.platform === 'win32').each(['publish-beta.sh', 'publish-beta-private.sh', 'sync-public-local.sh'])(
    'AC8: bash -n passes on %s',
    async (name) => {
      const r = await execa('bash', ['-n', repoPath(`${RELEASE_DIR}/${name}`)], { reject: false });
      expect(r.exitCode, r.stderr).toBe(0);
    },
  );

  it.each(PUBLISH_SCRIPTS)('AC8: %s checks the version of, packs and publishes packages/dev', async (name) => {
    const lines = shellLines(await releaseScript(name));
    const version = lines.filter((l) => /package\.json["')\]]*\.version/.test(l.line));
    const publish = lines.filter((l) => /\bnpm (publish|pack)\b/.test(l.line));
    expect(version.length).toBeGreaterThan(0);
    expect(publish.filter((l) => l.line.includes('npm publish')).length).toBeGreaterThanOrEqual(2); // dry run + real
    expect([...version, ...publish].filter((l) => !l.inPackage).map((l) => l.line)).toEqual([]);
    // Build and test still run before anything is published.
    const first = lines.findIndex((l) => l.line.includes('npm publish'));
    for (const cmd of ['npm ci', 'npm run build', 'npm test']) {
      const at = lines.findIndex((l) => l.line.includes(cmd));
      expect(at, cmd).toBeGreaterThanOrEqual(0);
      expect(at, cmd).toBeLessThan(first);
    }
  });

  it('AC8: the shipped-paths check of publish-beta.sh compares the new paths', async () => {
    const script = await releaseScript('publish-beta.sh');
    const lines = shellLines(script);
    const diff = lines.filter((l) => /\bgit diff\b/.test(l.line));
    expect(diff.length).toBeGreaterThan(0);
    const names = ['commands', 'agents', 'shared', 'rules', 'tech', 'src', 'package.json', 'THIRD_PARTY.md'];
    // Either the comparison runs inside packages/dev (cd), or every path it lists is under packages/dev.
    const insidePackage =
      lines.filter((l) => /^cd\s/.test(l.line) && l.inPackage).length > 0 && diff.every((l) => l.inPackage);
    if (!insidePackage) expect(names.filter((n) => !script.includes(`${PKG}/${n}`))).toEqual([]);
    const listed = /^\s*shipped=(['"])(.*)\1\s*$/m.exec(script)?.[2];
    if (listed !== undefined && !insidePackage) {
      // The engine is bundled into the package from packages/core/src: the one path outside packages/dev that ships.
      expect(listed.split(/\s+/).filter((entry) => entry !== '' && !entry.startsWith(`${PKG}/`) && entry !== 'packages/core/src')).toEqual([]);
    }
  });
});

// --- this repo's own tooling --------------------------------------------------------------------------------

/** Lines of the `## <title…>` section of a markdown text, up to the next `## ` heading. */
function section(md: string, title: string): string {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) return '';
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

// Private-repo only: .claude/, docs/ and CLAUDE.md are not in the public copy.
describe.skipIf(!PRIVATE)('monorepo layout — repo tooling follows the move (AC9)', () => {
  let tmp = '';
  afterEach(async () => {
    if (tmp !== '') await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    tmp = '';
  });
  const hook = async (mode: string, project: string) =>
    execa(process.execPath, [repoPath('.claude/hooks/flow-guard.mjs'), mode], {
      input: JSON.stringify({ cwd: project }),
      env: { CLAUDE_PROJECT_DIR: project },
      reject: false,
    });

  it('AC9: CLAUDE.md — the repo layout, the verify line and the flow name the packages/ paths', async () => {
    const claude = await text(repoPath('CLAUDE.md'));
    expect(section(claude, 'Repo layout')).toContain(`${PKG}/`);
    expect(claude).toContain(`node ${PKG}/dist/cli.js verify`);
    const flow = section(claude, 'Flow');
    expect(flow).not.toBe('');
    expect(flow).toMatch(/packages\/(\*|dev)\//);
  });

  it('AC9: every `node …dist/cli.js` command in the rules, agents, commands, skills and step skills runs packages/dev/dist/cli.js', async () => {
    const files = [
      'CLAUDE.md',
      'docs/dev/README.md',
      ...mdFiles('.claude/rules'),
      ...mdFiles('.claude/agents'),
      ...mdFiles('.claude/commands'),
      ...skillFiles('.claude/skills'),
      ...skillFiles('docs/dev/steps'),
    ];
    expect(files.length).toBeGreaterThan(10);
    const stale: string[] = [];
    let commands = 0;
    for (const rel of files) {
      (await text(repoPath(rel))).split('\n').forEach((line, i) => {
        for (const m of line.matchAll(/node\s+([\w./<>*-]*dist\/cli\.js)/g)) {
          commands += 1;
          if (m[1] !== `${PKG}/dist/cli.js`) stale.push(`${rel}:${i + 1}: ${m[0]}`);
        }
      });
    }
    expect(commands).toBeGreaterThan(10);
    expect(stale).toEqual([]);
  });

  it('AC9: the flow files that name `src/` or `test/` say they are under packages/', async () => {
    const files = [
      'CLAUDE.md',
      ...mdFiles('.claude/agents'),
      ...skillFiles('docs/dev/steps'),
      '.claude/skills/testing-vitest/SKILL.md',
    ];
    const stale: string[] = [];
    let naming = 0;
    for (const rel of files) {
      const body = await text(repoPath(rel));
      if (!/(?<![\w/*.-])(src|test)\//.test(body)) continue;
      naming += 1;
      if (!body.includes('packages/')) stale.push(rel);
    }
    expect(naming).toBeGreaterThan(3);
    expect(stale).toEqual([]);
  });

  it('AC9: the test checklists in docs/ point at the CLI built in packages/dev', async () => {
    const stale: string[] = [];
    let mentions = 0;
    for (const rel of mdFiles('docs').filter((f) => f.endsWith('-checklist.md'))) {
      (await text(repoPath(rel))).split('\n').forEach((line, i) => {
        for (const m of line.matchAll(/[\w./<>-]*dist\/cli\.js/g)) {
          mentions += 1;
          if (!m[0].endsWith(`${PKG}/dist/cli.js`)) stale.push(`${rel}:${i + 1}: ${m[0]}`);
        }
      });
    }
    expect(mentions).toBeGreaterThan(0);
    expect(stale).toEqual([]);
  });

  it('AC9: flow-guard — with no run open, the reminder names the packages/ code paths and the lookup tool', async () => {
    tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mk-guard-')));
    const r = await hook('prompt', tmp);
    expect(r.exitCode, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { hookSpecificOutput?: { hookEventName?: string; additionalContext?: string } };
    expect(out.hookSpecificOutput?.hookEventName).toBe('UserPromptSubmit');
    const context = out.hookSpecificOutput?.additionalContext ?? '';
    expect(context).toContain('node docs/dev/tools/lookup.mjs');
    expect(context).toMatch(/packages\/(\*|dev)\//);
  });

  it('AC9: flow-guard — same behaviour: a step in progress still blocks the end of the turn', async () => {
    tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mk-guard-')));
    await write(
      tmp,
      'docs/dev/specs/2026-01-01-sample/status.md',
      '| Step | State |\n|---|---|\n| C1 tests first | in-progress |\n',
    );
    const r = await hook('stop', tmp);
    expect(r.exitCode, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { decision?: string; reason?: string };
    expect(out.decision).toBe('block');
    expect(out.reason).toContain('2026-01-01-sample');
  });

  it('AC9: lookup — same behaviour from the repo root: project state first, then hits per source', async () => {
    const r = await execa(process.execPath, [repoPath('docs/dev/tools/lookup.mjs'), 'monorepo', 'layout'], {
      cwd: repoPath('.'),
      reject: false,
    });
    expect(r.exitCode, r.stderr).toBe(0);
    for (const source of ['## notes:', '## plan:', '## decisions:', '## knowledge:'])
      expect(r.stdout, source).toContain(source);
    expect(r.stdout.split('\n')[0]).toMatch(/^## Where we are/);
  });
});
