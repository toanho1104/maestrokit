import { runInit, type InitSummary } from '@maestrokit/core/commands/init.js';
import { loadPackageInfo, type PackageInfo } from '@maestrokit/core/package.js';
import { createTestIo, type TestIo } from './io.js';
import { maestrokit } from '../../src/edition.js';

export { setupProject, type ProjectSetup, type SetupOptions } from './setup.js';

export const FIXED_NOW = new Date('2026-01-02T03:04:05.000Z');

let packageInfo: Promise<PackageInfo> | undefined;
export function testPackageInfo(): Promise<PackageInfo> {
  return (packageInfo ??= loadPackageInfo(import.meta.url, maestrokit));
}

export interface InitRun {
  readonly result: InitSummary;
  readonly out: TestIo;
}

export interface InitRunOptions {
  readonly now?: () => Date;
  readonly signal?: AbortSignal;
  /** Content tree to install from; default = this repo (package root). */
  readonly contentRoot?: string;
}

async function callInit(projectDir: string, out: TestIo, options: InitRunOptions): Promise<InitSummary> {
  return runInit({
    cwd: projectDir,
    io: out.io,
    signal: options.signal ?? new AbortController().signal,
    pkg: await testPackageInfo(),
    now: options.now ?? (() => FIXED_NOW),
    ...(options.contentRoot === undefined ? {} : { contentRoot: options.contentRoot }),
  });
}

/** Calls runInit in-process with an injected, non-TTY Io. */
export async function initIn(projectDir: string, options: InitRunOptions = {}): Promise<InitRun> {
  const out = createTestIo(projectDir);
  const result = await callInit(projectDir, out, options);
  return { result, out };
}

/** Runs init and returns the rejection (fails the test when init resolves). */
export async function initRejects(projectDir: string, options: InitRunOptions = {}): Promise<{ error: unknown; out: TestIo }> {
  const out = createTestIo(projectDir);
  try {
    await callInit(projectDir, out, options);
  } catch (error) {
    return { error, out };
  }
  throw new Error('expected runInit to reject, but it resolved');
}
