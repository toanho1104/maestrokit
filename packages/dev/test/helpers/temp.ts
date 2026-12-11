import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileAt } from './repo-root.js';

/** Absolute path of the maestrokit repository (the package under test). */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/**
 * True when a private-repo-only file (`.claude/`, `docs/`, ...) is present. The public copy leaves
 * these out, so assertions on them use `skipIf(!hasRepoFile(rel))`. Repo-level paths are looked up at the
 * repository root, package paths in the package (`fileAt`).
 */
export const hasRepoFile = (rel: string): boolean => existsSync(fileAt(rel));
export const FIXTURES_DIR = path.join(REPO_ROOT, 'fixtures', 'minimal');

export type FixtureName = 'bare' | 'expo' | 'node-only' | 'rn-no-source' | 'no-manifest';
export const FIXTURE_NAMES: readonly FixtureName[] = ['bare', 'expo', 'node-only', 'rn-no-source', 'no-manifest'];

/** New empty temp directory, realpath-resolved (macOS /var → /private/var, Windows 8.3 names). */
export async function makeTempDir(prefix = 'mk-test-'): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  return realpath(dir);
}

export async function removeDir(dir: string): Promise<void> {
  if (!path.isAbsolute(dir)) throw new Error(`removeDir refuses a relative path (it would resolve against the cwd): ${dir}`);
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** Copies fixtures/minimal/<name>/ into `dest` (created when missing). Fixtures are never modified. */
export async function copyFixture(name: FixtureName, dest: string): Promise<string> {
  await mkdir(dest, { recursive: true });
  await cp(path.join(FIXTURES_DIR, name), dest, { recursive: true });
  return dest;
}

export async function exists(p: string): Promise<boolean> {
  try {
    await lstat(p);
    return true;
  } catch {
    return false;
  }
}

export function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

/**
 * Every file below `dir`, as sorted POSIX paths relative to `dir`.
 * Empty directories are listed with a trailing `/` so that created-and-left-behind folders are visible.
 */
export async function listTree(dir: string, options: { skip?: (rel: string) => boolean } = {}): Promise<string[]> {
  const out: string[] = [];
  async function walk(abs: string, rel: string): Promise<void> {
    const entries = await readdir(abs, { withFileTypes: true });
    if (entries.length === 0 && rel !== '') out.push(`${rel}/`);
    for (const entry of entries) {
      const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (options.skip?.(childRel)) continue;
      const childAbs = path.join(abs, entry.name);
      if (entry.isDirectory()) await walk(childAbs, childRel);
      else out.push(childRel);
    }
  }
  if (await exists(dir)) await walk(dir, '');
  return out.sort();
}

export const skipGitDir = (rel: string): boolean => rel === '.git' || rel.startsWith('.git/');

/** Map of relative path → sha256 of the bytes (directories: ''), for "nothing changed" checks. */
export async function snapshotTree(
  dir: string,
  options: { skip?: (rel: string) => boolean } = { skip: skipGitDir },
): Promise<Map<string, string>> {
  const snap = new Map<string, string>();
  for (const rel of await listTree(dir, options)) {
    if (rel.endsWith('/')) snap.set(rel, '');
    else snap.set(rel, sha256Hex(await readFile(path.join(dir, ...rel.split('/')))));
  }
  return snap;
}

/** Bytes of a file, or null when it does not exist. */
export async function readBytesOrNull(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function readJson<T = unknown>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T;
}

export async function writeText(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}

interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  [key: string]: unknown;
}

/** Rewrites <dir>/package.json through `edit` (2-space JSON, LF). */
export async function editManifest(dir: string, edit: (m: Manifest) => void): Promise<void> {
  const file = path.join(dir, 'package.json');
  const manifest = await readJson<Manifest>(file);
  edit(manifest);
  await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`);
}

export function normalizeEol(text: string): string {
  return text.replace(/\r\n/g, '\n');
}
