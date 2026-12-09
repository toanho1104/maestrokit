import type * as FsPromises from 'node:fs/promises';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeFileAtomic } from '@maestrokit/core/atomic-write.js';
import { buildMap } from '@maestrokit/core/code-map.js';
import { BASELINE_FILE, writeBaseline } from '@maestrokit/core/verify-baseline.js';
import type { VerifyReport } from '@maestrokit/core/verify.js';
import { setupCodeProject } from '../helpers/code-project.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// MVP cleanup BR5 / AC5. `rename` is the only thing mocked: it passes through to the real
// one and records its calls, and fails on demand — a failing rename cannot be produced with a real temp dir when
// tests run as root (TV-04: mock only what you cannot run).
const fsSpy = vi.hoisted(() => ({ failRename: false, renames: [] as [string, string][] }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  const rename: typeof real.rename = async (from, to) => {
    fsSpy.renames.push([String(from), String(to)]);
    if (fsSpy.failRename) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    return real.rename(from, to);
  };
  return { ...real, rename, default: { ...real, rename } };
});

const cleanup: string[] = [];
beforeEach(() => {
  fsSpy.failRename = false;
  fsSpy.renames.length = 0;
});
afterEach(async () => {
  fsSpy.failRename = false;
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function tempDir(): Promise<string> {
  const d = await makeTempDir('mk-atomic-');
  cleanup.push(d);
  return d;
}
const tmpFiles = async (dir: string): Promise<string[]> => (await readdir(dir)).filter((f) => f.endsWith('.tmp'));

describe('writeFileAtomic (BR5)', () => {
  it('AC5: writes the text, creating missing folders, and leaves no *.tmp', async () => {
    const dir = await tempDir();
    const target = path.join(dir, 'a', 'b', 'files.json');
    await writeFileAtomic(target, '{"x":1}\n');
    expect(await readFile(target, 'utf8')).toBe('{"x":1}\n');
    expect(await tmpFiles(path.dirname(target))).toEqual([]);
  });

  it('AC5: writes a temp file in the same folder, then renames it onto the target', async () => {
    const dir = await tempDir();
    const target = path.join(dir, 'files.json');
    await writeFileAtomic(target, 'new\n');
    expect(fsSpy.renames).toHaveLength(1);
    const [from, to] = fsSpy.renames[0]!;
    expect(path.resolve(to)).toBe(path.resolve(target));
    expect(path.dirname(path.resolve(from))).toBe(path.dirname(path.resolve(target)));
    expect(from.endsWith('.tmp')).toBe(true);
  });

  it('BR5: replaces an existing file', async () => {
    const dir = await tempDir();
    const target = path.join(dir, 'files.json');
    await writeFile(target, 'old\n');
    await writeFileAtomic(target, 'new\n');
    expect(await readFile(target, 'utf8')).toBe('new\n');
  });

  it('AC5: a failing rename throws the fs error, keeps the old file and removes the temp file', async () => {
    const dir = await tempDir();
    const target = path.join(dir, 'files.json');
    await writeFile(target, 'old\n');
    fsSpy.failRename = true;
    await expect(writeFileAtomic(target, 'new\n')).rejects.toMatchObject({ code: 'EPERM' });
    expect(await readFile(target, 'utf8')).toBe('old\n');
    expect(await tmpFiles(dir)).toEqual([]);
  });

  it('a real rename failure (target is a non-empty folder) throws and removes the temp file', async () => {
    const dir = await tempDir();
    const target = path.join(dir, 'files.json');
    await mkdir(target);
    await writeFile(path.join(target, 'keep.txt'), 'k\n');
    await expect(writeFileAtomic(target, 'new\n')).rejects.toThrow();
    expect(await readFile(path.join(target, 'keep.txt'), 'utf8')).toBe('k\n');
    expect(await tmpFiles(dir)).toEqual([]);
  });
});

describe('buildMap writes files.json atomically (BR5, AC5)', () => {
  const MAP = ['.maestrokit', 'knowledge', 'map'];

  async function project() {
    const p = await setupCodeProject();
    cleanup.push(p.root);
    return p;
  }

  it('AC5: after map, files.json is written through a temp file + rename and no *.tmp is left', async () => {
    const p = await project();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const mapDir = path.join(p.dir, ...MAP);
    expect(await readdir(mapDir)).toEqual(['files.json']);
    expect(fsSpy.renames.some(([, to]) => path.resolve(to) === path.join(mapDir, 'files.json'))).toBe(true);
  });

  it('AC5: a failing rename leaves the old files.json intact (and no *.tmp)', async () => {
    const p = await project();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const file = path.join(p.dir, ...MAP, 'files.json');
    const before = await readFile(file, 'utf8');
    await p.write('src/utils/format.ts', 'export const changed = 1;\n');
    fsSpy.failRename = true;
    await expect(buildMap({ name: maestrokit.name, cwd: p.dir })).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe(before);
    expect(await tmpFiles(path.dirname(file))).toEqual([]);
  });

  it('BR5: an unchanged map is not rewritten (no rename on the second run)', async () => {
    const p = await project();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    fsSpy.renames.length = 0;
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(fsSpy.renames).toEqual([]);
  });
});

describe('writeBaseline uses the atomic write', () => {
  const report: VerifyReport = {
    steps: [{ name: 'typecheck', command: 'tsc', status: 'fail', exitCode: 2, tail: [], failures: [{ file: 'src/a.ts', line: 1, code: 'TS1', message: 'm' }], preExisting: 0, parsed: true, unread: [] }],
    ok: false,
    interrupted: false,
    baseline: false,
    warning: null,
  };

  it('plan Interfaces: a failing rename → WRITE_FAILED, the old baseline intact, no *.tmp', async () => {
    const dir = await tempDir();
    const file = path.join(dir, ...BASELINE_FILE.split('/'));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'old\n');
    fsSpy.failRename = true;
    await expect(writeBaseline(dir, report, null)).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    expect(await readFile(file, 'utf8')).toBe('old\n');
    expect(await tmpFiles(path.dirname(file))).toEqual([]);
  });
});
