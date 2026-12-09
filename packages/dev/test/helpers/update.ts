import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { runInit, type InitSummary } from '@maestrokit/core/commands/init.js';
import { runUninstall, type UninstallSummary } from '@maestrokit/core/commands/uninstall.js';
import { runUpdate, type UpdateSummary } from '@maestrokit/core/commands/update.js';
import type { PackageInfo } from '@maestrokit/core/package.js';
import { createTestIo, type TestIo } from './io.js';
import { FIXED_NOW, testPackageInfo } from './project.js';
import { listTree, makeTempDir, readBytesOrNull, sha256Hex, snapshotTree, writeText } from './temp.js';

/** update / uninstall: helpers for update / uninstall tests (non-TTY Io, injected content roots). */

export const skillMd = (name: string, body = ''): string =>
  `---\nname: ${name}\ndescription: d\nkind: role\ntier: 1\nversion: 1.0.0\n---\n# ${name}\n${body}`;

/** A content tree in a new temp dir (content-root-relative POSIX → text). */
export async function makeContent(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await makeTempDir('mk-content-');
  for (const [rel, text] of Object.entries(files)) await writeText(path.join(root, ...rel.split('/')), text);
  return root;
}

export async function pkgWith(version?: string): Promise<PackageInfo> {
  const base = await testPackageInfo();
  return version === undefined ? base : { ...base, version };
}

export interface RunOptions {
  readonly contentRoot?: string;
  readonly version?: string;
  readonly signal?: AbortSignal;
}

export async function initWith(projectDir: string, o: RunOptions = {}): Promise<{ result: InitSummary; out: TestIo }> {
  const out = createTestIo(projectDir);
  const result = await runInit({
    cwd: projectDir,
    io: out.io,
    signal: o.signal ?? new AbortController().signal,
    pkg: await pkgWith(o.version),
    now: () => FIXED_NOW,
    ...(o.contentRoot === undefined ? {} : { contentRoot: o.contentRoot }),
  });
  return { result, out };
}

/**
 * Adds stack skills to an install as `skills add` / the learn step do (runUpdate with `addSkills`, silent).
 * Changed for git-required init (BR2): init installs no stack skill, so tests that need one installed add it after init.
 */
export async function addSkills(projectDir: string, skills: readonly string[], o: RunOptions = {}): Promise<UpdateSummary> {
  const out = createTestIo(projectDir);
  return runUpdate({
    cwd: projectDir,
    io: out.io,
    signal: o.signal ?? new AbortController().signal,
    pkg: await pkgWith(o.version),
    force: false,
    addSkills: [...skills],
    silent: true,
    now: () => FIXED_NOW,
    ...(o.contentRoot === undefined ? {} : { contentRoot: o.contentRoot }),
  });
}

async function callUpdate(projectDir: string, out: TestIo, o: RunOptions & { force?: boolean }): Promise<UpdateSummary> {
  return runUpdate({
    cwd: projectDir,
    io: out.io,
    signal: o.signal ?? new AbortController().signal,
    pkg: await pkgWith(o.version),
    force: o.force ?? false,
    ...(o.contentRoot === undefined ? {} : { contentRoot: o.contentRoot }),
  });
}

export async function updateIn(projectDir: string, o: RunOptions & { force?: boolean } = {}): Promise<{ result: UpdateSummary; out: TestIo }> {
  const out = createTestIo(projectDir);
  const result = await callUpdate(projectDir, out, o);
  return { result, out };
}

export async function updateRejects(projectDir: string, o: RunOptions & { force?: boolean } = {}): Promise<{ error: unknown; out: TestIo }> {
  const out = createTestIo(projectDir);
  try {
    await callUpdate(projectDir, out, o);
  } catch (error) {
    return { error, out };
  }
  throw new Error('expected runUpdate to reject, but it resolved');
}

async function callUninstall(projectDir: string, out: TestIo, o: { yes?: boolean; signal?: AbortSignal }): Promise<UninstallSummary> {
  return runUninstall({ pkg: await testPackageInfo(), cwd: projectDir, io: out.io, signal: o.signal ?? new AbortController().signal, yes: o.yes ?? false });
}

export async function uninstallIn(projectDir: string, o: { yes?: boolean; signal?: AbortSignal } = {}): Promise<{ result: UninstallSummary; out: TestIo }> {
  const out = createTestIo(projectDir);
  const result = await callUninstall(projectDir, out, { yes: true, ...o });
  return { result, out };
}

export async function uninstallRejects(projectDir: string, o: { yes?: boolean; signal?: AbortSignal } = {}): Promise<{ error: unknown; out: TestIo }> {
  const out = createTestIo(projectDir);
  try {
    await callUninstall(projectDir, out, o);
  } catch (error) {
    return { error, out };
  }
  throw new Error('expected runUninstall to reject, but it resolved');
}

/** A count that the summary may hold as a number or as the list of paths. */
export const countOf = (v: unknown): number => (typeof v === 'number' ? v : Array.isArray(v) ? v.length : Number.NaN);

export interface RecordJson {
  packageVersion: string;
  stack: { id: string; variant: string } | null;
  files: { path: string; sha256: string }[];
  excludeEntries: string[] | null;
  settings?: { path: string; created: boolean; added: string[] } | null;
}
export const readRecord = async (projectDir: string): Promise<RecordJson> =>
  JSON.parse(await readFile(path.join(projectDir, '.maestrokit', 'install.json'), 'utf8')) as RecordJson;

/** Skips every .git folder or file at any depth. */
export const noGit = (rel: string): boolean => rel.split('/').includes('.git');

/** Content of the tree (without .git) plus the bytes of the exclude file: equal = nothing changed. */
export async function projectState(root: string, excludePath: string): Promise<{ tree: Map<string, string>; exclude: string | null }> {
  const bytes = await readBytesOrNull(excludePath).catch(() => null);
  return { tree: await snapshotTree(root, { skip: noGit }), exclude: bytes === null ? null : sha256Hex(bytes) };
}

/** mtime (ms) of every file below `dir` (without .git), plus `extra` absolute files. */
export async function mtimes(dir: string, extra: readonly string[] = []): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const rel of await listTree(dir, { skip: noGit })) {
    if (rel.endsWith('/')) continue;
    out.set(rel, (await stat(path.join(dir, ...rel.split('/')))).mtimeMs);
  }
  for (const file of extra) {
    const s = await stat(file).catch(() => null);
    out.set(file, s === null ? -1 : s.mtimeMs);
  }
  return out;
}

/** Lines of the maestrokit block of an exclude text. */
export function excludeBlock(text: string): string[] {
  const all = text.replace(/\r\n/g, '\n').split('\n');
  const start = all.findIndex((l) => l.startsWith('# >>> maestrokit'));
  const end = all.findIndex((l) => l.startsWith('# <<< maestrokit'));
  if (start < 0 || end < start) return [];
  return all.slice(start + 1, end);
}
