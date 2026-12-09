import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { loadPackageInfo } from '@maestrokit/core/package.js';
import { REPO_ROOT } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'mk-pkg-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const moduleUrl = (...segments: string[]): URL => pathToFileURL(path.join(dir, ...segments, 'mod.js'));

describe('loadPackageInfo', () => {
  it('finds the repo package from src/ with the version and bugs url of package.json', async () => {
    const repoRoot = REPO_ROOT;
    const pkg = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8')) as {
      version: string;
      bugs: { url: string };
    };
    expect(await loadPackageInfo(pathToFileURL(path.join(REPO_ROOT, 'src', 'core', 'package.ts')), maestrokit)).toEqual({
      root: repoRoot,
      version: pkg.version,
      bugsUrl: pkg.bugs.url,
      edition: maestrokit,
    });
  });

  it('skips package.json files of other packages and broken JSON on the way up', async () => {
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'maestrokit', version: '1.2.3', bugs: 'https://b' }),
    );
    await mkdir(path.join(dir, 'a', 'b'), { recursive: true });
    await writeFile(path.join(dir, 'a', 'package.json'), '{ not json');
    await writeFile(path.join(dir, 'a', 'b', 'package.json'), JSON.stringify({ name: 'other', version: '9.9.9' }));
    expect(await loadPackageInfo(moduleUrl('a', 'b'), maestrokit)).toEqual({ root: dir, version: '1.2.3', bugsUrl: 'https://b', edition: maestrokit });
  });

  it('accepts a UTF-8 BOM in its own package.json', async () => {
    await writeFile(
      path.join(dir, 'package.json'),
      `\uFEFF${JSON.stringify({ name: 'maestrokit', version: '1.0.0', bugs: { url: 'u' } })}`,
    );
    expect((await loadPackageInfo(moduleUrl(), maestrokit)).version).toBe('1.0.0');
  });

  it('reports a damaged package when its own package.json lacks a version', async () => {
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'maestrokit', bugs: 'u' }));
    await expect(loadPackageInfo(moduleUrl(), maestrokit)).rejects.toMatchObject({ code: 'PACKAGE_CONTENT_INVALID' });
  });

  it('reports a damaged package when no maestrokit package.json exists above the module', async () => {
    const error: unknown = await loadPackageInfo(pathToFileURL(path.join(path.parse(dir).root, 'mod.js')), maestrokit).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MaestroError);
    expect(error).toMatchObject({ code: 'PACKAGE_CONTENT_INVALID' });
  });
});
