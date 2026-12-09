import { existsSync } from 'node:fs';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { PACKAGE_ROOT, packagePath } from '../helpers/repo-root.js';

// Monorepo layout, AC3: the package published from packages/dev ships the product content and the build, nothing else.
// (The one-time proof "same paths and sizes as before the move" passed in both verify rounds and was dropped: it
// would break on every later edit of a shipped file.)
const ROOT_FILES = ['package.json', 'README.md', 'LICENSE', 'THIRD_PARTY.md'];
const CONTENT_FOLDERS = ['commands', 'agents', 'shared', 'rules', 'tech'];
const NEVER_SHIPPED = ['src', 'test', 'fixtures', 'scripts'];

interface Packed {
  path: string;
  size: number;
}

/** Runs npm portably: through npm's own JS entry when npm started the tests, else via the shell on Windows. */
async function packed(): Promise<Packed[]> {
  // Without its own manifest npm would walk up and pack the folder above: the package must be here first.
  expect(existsSync(packagePath('package.json')), 'packages/dev/package.json').toBe(true);
  const args = ['pack', '--dry-run', '--json', '--ignore-scripts'];
  const cli = process.env.npm_execpath;
  const r =
    cli && /\.(c?js|mjs)$/.test(cli)
      ? await execa(process.execPath, [cli, ...args], { cwd: PACKAGE_ROOT, reject: false })
      : await execa('npm', args, { cwd: PACKAGE_ROOT, reject: false, shell: process.platform === 'win32' });
  expect(r.exitCode, r.stderr).toBe(0);
  const [report] = JSON.parse(r.stdout.slice(r.stdout.indexOf('['))) as [{ name: string; files: Packed[] }];
  expect(report.name).toBe('maestrokit');
  return report.files.map((f) => ({ path: f.path.replace(/\\/g, '/'), size: f.size }));
}

describe('monorepo layout — the published package (AC3)', () => {
  it('AC3: npm pack in packages/dev lists only the manifest, README, LICENSE, THIRD_PARTY.md, dist/ and the five content folders', async () => {
    const paths = (await packed()).map((f) => f.path);
    const allowed = (file: string): boolean =>
      ROOT_FILES.includes(file) || ['dist', ...CONTENT_FOLDERS].some((folder) => file.startsWith(`${folder}/`));
    expect(paths.filter((file) => !allowed(file))).toEqual([]);
    expect(paths.filter((file) => NEVER_SHIPPED.some((folder) => file.startsWith(`${folder}/`)))).toEqual([]);
  });

  it('AC3: the package holds the built CLI, its four root files and at least one file of each content folder', async () => {
    const paths = (await packed()).map((f) => f.path);
    expect(['dist/cli.js', 'dist/main.js', ...ROOT_FILES].filter((file) => !paths.includes(file))).toEqual([]);
    expect(CONTENT_FOLDERS.filter((folder) => !paths.some((file) => file.startsWith(`${folder}/`)))).toEqual([]);
  });
});
