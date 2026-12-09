import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { runTransaction, type StagedItem } from '@maestrokit/core/transaction.js';
import { exists, listTree, makeTempDir, removeDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function tempProject(): Promise<string> {
  const dir = await makeTempDir('mk-tx-');
  cleanup.push(dir);
  return dir;
}

const fileItem = (target: string): StagedItem => ({ target, write: (dest) => writeFile(dest, 'x\n') });

/** Runs the transaction and returns its rejection (fails the test when it resolves). */
async function rejection(run: Promise<void>): Promise<unknown> {
  try {
    await run;
  } catch (error) {
    return error;
  }
  throw new Error('expected runTransaction to reject, but it resolved');
}

describe('runTransaction rollback errors (BR3)', () => {
  it('AC4: a failed restore → MaestroError whose paths hold the absolute rollbackTarget and whose hint says "restore it by hand"', async () => {
    const dir = await tempProject();
    const target = path.join(dir, '.git', 'info', 'exclude');
    const error = await rejection(
      runTransaction(dir, [fileItem('a/one.md')], new AbortController().signal, maestrokit.name, {
        afterPlace: () => Promise.reject(new Error('exclude write failed')),
        onRollback: () => Promise.reject(new Error('restore failed')),
        rollbackTarget: target,
      }),
    );
    expect(error).toBeInstanceOf(MaestroError);
    const e = error as MaestroError;
    expect(path.isAbsolute(target)).toBe(true);
    expect(e.paths).toContain(target);
    expect(e.hint ?? '').toContain('restore it by hand');
  });

  it('AC4: the old fixed label is gone from paths and the placed files were still removed', async () => {
    const dir = await tempProject();
    const target = path.join(dir, '.git', 'info', 'exclude');
    const error = (await rejection(
      runTransaction(dir, [fileItem('a/one.md')], new AbortController().signal, maestrokit.name, {
        afterPlace: () => Promise.reject(new Error('exclude write failed')),
        onRollback: () => Promise.reject(new Error('restore failed')),
        rollbackTarget: target,
      }),
    )) as MaestroError;
    expect(e(error).paths.some((p) => p.startsWith('git exclude file'))).toBe(false);
    expect(await exists(path.join(dir, 'a', 'one.md'))).toBe(false);
    expect(await listTree(dir)).toEqual([]);
  });

  it('BR3: a successful restore keeps the clean "Nothing was changed" hint and no paths', async () => {
    const dir = await tempProject();
    const error = (await rejection(
      runTransaction(dir, [fileItem('one.md')], new AbortController().signal, maestrokit.name, {
        afterPlace: () => Promise.reject(new Error('exclude write failed')),
        onRollback: () => Promise.resolve(),
        rollbackTarget: path.join(dir, 'exclude'),
      }),
    )) as MaestroError;
    expect(error).toBeInstanceOf(MaestroError);
    expect(error.paths).toEqual([]);
    expect(error.hint ?? '').toContain('Nothing was changed');
  });
});

function e(error: unknown): MaestroError {
  expect(error).toBeInstanceOf(MaestroError);
  return error as MaestroError;
}
