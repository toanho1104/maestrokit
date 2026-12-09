import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { repoPath } from '../helpers/repo-root.js';

/** `packages/vibe`: the second edition, built by the root `npm run build`. */
export const VIBE_ROOT = repoPath('packages/vibe');
export const VIBE_CLI = path.join(VIBE_ROOT, 'dist', 'cli.js');
export const DEV_ROOT = repoPath('packages/dev');
export const DEV_CLI = path.join(DEV_ROOT, 'dist', 'cli.js');
export const SPEC_DIR = repoPath('docs/dev/specs/2026-12-09-vibe-package');
/** The public copy has neither packages/vibe nor the spec folder: the tests that need them skip there. */
export const HAS_VIBE = existsSync(path.join(VIBE_ROOT, 'package.json'));
export const HAS_SPEC = existsSync(path.join(SPEC_DIR, 'help-before.txt'));

export interface Run {
  readonly exitCode: number | undefined;
  readonly stdout: string;
  readonly stderr: string;
}

/** Spawns a built bin with NO_COLOR / CI set and an optional isolated HOME. */
export async function runBin(cli: string, args: readonly string[], cwd: string, env: Record<string, string> = {}): Promise<Run> {
  if (!existsSync(cli)) throw new Error(`${cli} not found: run "npm run build" first`);
  const r = await execa(process.execPath, [cli, ...args], {
    cwd,
    env: { ...process.env, NO_COLOR: '1', CI: '1', ...env },
    extendEnv: false,
    reject: false,
    stdin: 'ignore',
    timeout: 30_000,
  });
  return { exitCode: r.exitCode, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? '') };
}

export const runVibe = (args: readonly string[], cwd: string, env?: Record<string, string>): Promise<Run> => runBin(VIBE_CLI, args, cwd, env);
export const runDev = (args: readonly string[], cwd: string, env?: Record<string, string>): Promise<Run> => runBin(DEV_CLI, args, cwd, env);

export async function readText(p: string): Promise<string> {
  return (await readFile(p, 'utf8')).replace(/\r\n/g, '\n');
}

export async function readPkg(dir: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8')) as Record<string, unknown>;
}

/** Sorted file paths `npm pack --dry-run` would publish from `dir` (scripts ignored: no prepack build noise). */
export async function packList(dir: string): Promise<string[]> {
  const cli = process.env.npm_execpath;
  const args = ['pack', '--dry-run', '--json', '--ignore-scripts'];
  const r =
    cli && /\.(c?js|mjs)$/.test(cli)
      ? await execa(process.execPath, [cli, ...args], { cwd: dir, reject: false })
      : await execa('npm', args, { cwd: dir, reject: false, shell: process.platform === 'win32' });
  if (r.exitCode !== 0) throw new Error(`npm pack failed (${r.exitCode}): ${String(r.stderr).slice(-300)}`);
  const json = JSON.parse(String(r.stdout)) as { files: { path: string }[] }[];
  return (json[0]?.files ?? []).map((f) => f.path).sort();
}
