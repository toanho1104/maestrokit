import { lstat } from 'node:fs/promises';
import path from 'node:path';

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

const LOCKFILES: readonly (readonly [string, PackageManager])[] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
];

/** The project's package manager from its lockfile in `dir` (not in subfolders); npm when none (BR1). */
export async function detectPackageManager(dir: string): Promise<PackageManager> {
  for (const [file, manager] of LOCKFILES) {
    try {
      await lstat(path.join(dir, file));
      return manager;
    } catch {
      // not this one
    }
  }
  return 'npm';
}
