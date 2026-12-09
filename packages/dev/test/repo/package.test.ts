import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { readJson, REPO_ROOT } from '../helpers/temp.js';

interface Pkg {
  name: string; version: string; type?: string; bin?: Record<string, string>; files?: string[];
  engines?: Record<string, string>; scripts?: Record<string, string>; license?: string;
  repository?: unknown; description?: string; keywords?: string[]; exports?: Record<string, string>;
}
const pkg = (): Promise<Pkg> => readJson<Pkg>(path.join(REPO_ROOT, 'package.json'));

/** Runs npm portably: through npm's own JS entry when npm started the tests, else via the shell on Windows. */
async function npm(args: readonly string[]) {
  const cli = process.env.npm_execpath;
  if (cli && /\.(c?js|mjs)$/.test(cli)) return execa(process.execPath, [cli, ...args], { cwd: REPO_ROOT, reject: false });
  return execa('npm', args, { cwd: REPO_ROOT, reject: false, shell: process.platform === 'win32' });
}

describe('package.json (BR1)', () => {
  it('TC1a: single ESM package maestrokit with the maestrokit bin → dist/cli.js, valid SemVer version (A5)', async () => {
    const p = await pkg();
    expect(p.name).toBe('maestrokit');
    expect(p.version).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
    expect(p.type).toBe('module');
    expect(p.bin).toEqual({ maestrokit: 'dist/cli.js' });
    expect(p.license).toBe('MIT');
    expect(p.repository).toBeDefined();
    expect(p.description).toBeTruthy();
    expect(p.keywords?.length).toBeGreaterThan(0);
  });

  it('TC1b: scripts build, test, typecheck, lint, format, test:cli, check:skills exist; prepack builds', async () => {
    const scripts = (await pkg()).scripts ?? {};
    for (const name of ['build', 'test', 'typecheck', 'lint', 'test:cli', 'check:skills', 'prepack']) {
      expect(scripts[name], name).toBeTruthy();
    }
    // Monorepo layout: prettier runs once for the whole repository, so `format` is a script of the root manifest.
    const rootScripts = (await readJson<Pkg>(repoPath('package.json'))).scripts ?? {};
    expect(rootScripts.format, 'format (root manifest)').toBeTruthy();
  });

  it('TC1c: the lockfile is committed', async () => {
    // Monorepo layout: one lockfile, at the repository root; the package is its `packages/dev` workspace entry.
    const lock = await readJson<{ name: string; lockfileVersion: number; packages?: Record<string, { name?: string }> }>(repoPath('package-lock.json'));
    expect(lock.name).toBe('maestrokit-workspace');
    expect(lock.packages?.['packages/dev']?.name).toBe('maestrokit');
  });

  // Changed by install rules (BR1): rules/ is shipped now.
  it('TC3a/AC5 (BR4): files whitelist is exactly the published list (rules/ included), without templates/', async () => {
    expect([...((await pkg()).files ?? [])].sort()).toEqual(['dist/', 'commands/', 'agents/', 'rules/', 'shared/', 'tech/', 'THIRD_PARTY.md'].sort());
  });

  it('TC3a: keywords name every supported stack', async () => {
    expect((await pkg()).keywords).toEqual(expect.arrayContaining(['react-native', 'expo', 'flutter', 'dart']));
  });
});

describe('npm pack contents (AC3, BR2)', () => {
  it('TC3b: publishes the CLI and product content only', async () => {
    const r = await npm(['pack', '--dry-run', '--json', '--ignore-scripts']);
    expect(r.exitCode, r.stderr).toBe(0);
    const json = r.stdout.slice(r.stdout.indexOf('['));
    const [report] = JSON.parse(json) as [{ files: { path: string }[] }];
    const files = report.files.map((f) => f.path.replace(/\\/g, '/'));
    for (const required of [
      'package.json', 'README.md', 'LICENSE', 'THIRD_PARTY.md', 'dist/cli.js', 'dist/main.js',
      'commands/mk-feat.md', 'commands/mk-feat-fast.md', 'agents/tester/mk-tester.md',
      'agents/tester/skills/mk-test/SKILL.md', 'rules/mk-rules.md', 'rules/mk-ask.md', 'shared/mk-plan/references/structure-expo.md',
      'tech/frameworks/react-native/rn-core/SKILL.md',
    ]) {
      expect(files, required).toContain(required);
    }
    // Changed for git-required init (stack profiles removed): stack profiles are no longer shipped.
    expect(files.filter((f) => f.endsWith('/stack.yaml')), 'stack.yaml').toEqual([]);
    const forbidden = ['.claude/', 'docs/', 'fixtures/', 'evals/', 'src/', 'test/', '.github/', '.changeset/', 'scripts/', 'node_modules/'];
    for (const prefix of forbidden) {
      expect(files.filter((f) => f.startsWith(prefix)), prefix).toEqual([]);
    }
  });
});
