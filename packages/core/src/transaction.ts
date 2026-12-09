import { mkdir, mkdtemp, rename, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { MaestroError } from './errors.js';

export interface StagedItem {
  /** Project-relative POSIX target (file or folder). Items are placed in array order. */
  readonly target: string;
  /** Writes the item at `dest` inside the staging folder. */
  readonly write: (dest: string) => Promise<void>;
}

export interface TransactionSteps {
  /** Runs after every item is in place; a failure here rolls everything back. */
  readonly afterPlace?: () => Promise<void>;
  /** Undoes what `afterPlace` changed. */
  readonly onRollback?: () => Promise<void>;
  /** Absolute path that `onRollback` restores; shown when the restore fails. */
  readonly rollbackTarget?: string;
}

const STAGING_PREFIX = '.maestrokit-staging-';
const abs = (root: string, rel: string): string => path.join(root, ...rel.split('/'));

const REMOVE = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 } as const;

function rolledBack(
  name: string,
  error: unknown,
  signal: AbortSignal,
  leftovers: readonly string[],
  restoreFailed: string | null,
): MaestroError {
  const hints: string[] = [];
  if (leftovers.length > 0) hints.push(`Some files could not be removed; delete them, then run ${name} init again.`);
  if (restoreFailed !== null) hints.push(`The git exclude file could not be restored; restore it by hand: ${restoreFailed}`);
  const clean = hints.length === 0;
  if (error instanceof MaestroError && clean) return error;
  const base = error instanceof MaestroError ? error : signal.aborted ? interrupted() : null;
  const paths = [...(base?.paths ?? []), ...leftovers, ...(restoreFailed === null ? [] : [restoreFailed])];
  return new MaestroError(base?.code ?? 'WRITE_FAILED', base?.message ?? `Could not install: ${(error as Error).message}`, {
    hint: clean ? `Nothing was changed. Fix the problem, then run ${name} init again.` : hints.join(' '),
    paths,
    cause: error,
  });
}

function interrupted(): MaestroError {
  return new MaestroError('INTERRUPTED', 'Interrupted — nothing was installed');
}

/** Creates the missing parent folders of `target`, returning those it created (outermost first). */
async function ensureParents(projectDir: string, target: string): Promise<string[]> {
  const created: string[] = [];
  const parts = target.split('/').slice(0, -1);
  for (let i = 1; i <= parts.length; i += 1) {
    const dir = abs(projectDir, parts.slice(0, i).join('/'));
    try {
      await mkdir(dir);
      created.push(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  return created;
}

/**
 * Stages every item in a temp folder inside the project, then moves them into place. Any failure
 * or an abort removes what this run created and calls `onRollback`.
 */
export async function runTransaction(
  projectDir: string,
  items: readonly StagedItem[],
  signal: AbortSignal,
  name: string,
  steps: TransactionSteps = {},
): Promise<void> {
  if (signal.aborted) throw interrupted();
  const staging = await mkdtemp(path.join(projectDir, STAGING_PREFIX));
  const placed: string[] = [];
  const createdDirs: string[] = [];
  let afterPlaceStarted = false;
  try {
    for (const item of items) {
      if (signal.aborted) throw interrupted();
      const dest = abs(staging, item.target);
      await mkdir(path.dirname(dest), { recursive: true });
      await item.write(dest);
    }
    for (const item of items) {
      if (signal.aborted) throw interrupted();
      createdDirs.push(...(await ensureParents(projectDir, item.target)));
      const dest = abs(projectDir, item.target);
      await rename(abs(staging, item.target), dest);
      placed.push(dest);
    }
    if (signal.aborted) throw interrupted();
    afterPlaceStarted = true;
    await steps.afterPlace?.();
  } catch (error) {
    // Best effort: a failing cleanup step must not hide the original error (F1).
    const leftovers: string[] = [];
    const rel = (p: string): string => path.relative(projectDir, p).split(path.sep).join('/');
    for (const dest of placed.reverse()) {
      await rm(dest, REMOVE).catch(() => leftovers.push(rel(dest)));
    }
    for (const dir of createdDirs.reverse()) await rmdir(dir).catch(() => undefined);
    let restoreFailed: string | null = null;
    if (afterPlaceStarted && steps.onRollback !== undefined) {
      await steps.onRollback().catch(() => {
        restoreFailed = steps.rollbackTarget ?? 'git exclude file';
      });
    }
    await rm(staging, REMOVE).catch(() => leftovers.push(`${rel(staging)}/`));
    throw rolledBack(name, error, signal, leftovers, restoreFailed);
  }
  await rm(staging, REMOVE).catch(() => undefined); // all is in place; a leftover staging folder is harmless
}
