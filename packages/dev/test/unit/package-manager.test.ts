import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detectPackageManager } from '@maestrokit/core/package-manager.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

describe('detectPackageManager (BR1)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await makeTempDir();
    await writeFile(path.join(dir, 'package.json'), '{"name":"x","version":"1.0.0"}\n');
  });
  afterEach(async () => {
    await removeDir(dir);
  });

  it.each([
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ] as const)('AC1: %s → %s', async (lockfile, manager) => {
    await writeFile(path.join(dir, lockfile), '');
    expect(await detectPackageManager(dir)).toBe(manager);
  });

  it('AC1: no lockfile → npm', async () => {
    expect(await detectPackageManager(dir)).toBe('npm');
  });

  it('AC1: a lockfile in a subfolder does not count → npm', async () => {
    await mkdir(path.join(dir, 'other'));
    await writeFile(path.join(dir, 'other', 'pnpm-lock.yaml'), '');
    expect(await detectPackageManager(dir)).toBe('npm');
  });
});
