import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exists, FIXTURE_NAMES, FIXTURES_DIR, listTree, readJson } from '../helpers/temp.js';

interface Manifest { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
const deps = (m: Manifest): Record<string, string> => ({ ...m.dependencies, ...m.devDependencies });
const manifest = (name: string): Promise<Manifest> => readJson<Manifest>(path.join(FIXTURES_DIR, name, 'package.json'));

describe('fixtures/minimal (AC5, BR4)', () => {
  it('TC5a: holds exactly the five BR4 cases', async () => {
    const dirs = (await readdir(FIXTURES_DIR, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
    expect(dirs.sort()).toEqual([...FIXTURE_NAMES].sort());
  });

  it('TC5b: no fixture contains a .git folder or file', async () => {
    const all = await listTree(FIXTURES_DIR);
    expect(all.filter((f) => f.split('/').includes('.git'))).toEqual([]);
  });

  it('TC5c: each fixture is the case it claims', async () => {
    expect(deps(await manifest('bare'))).toHaveProperty('react-native');
    expect(deps(await manifest('bare'))).not.toHaveProperty('expo');
    const expo = deps(await manifest('expo'));
    for (const name of ['react-native', 'expo', 'expo-router']) expect(typeof expo[name], name).toBe('string');
    expect(deps(await manifest('node-only'))).not.toHaveProperty('react-native');
    expect(deps(await manifest('rn-no-source'))).toHaveProperty('react-native');
    expect(await exists(path.join(FIXTURES_DIR, 'no-manifest', 'package.json'))).toBe(false);
    expect((await listTree(path.join(FIXTURES_DIR, 'no-manifest'))).length).toBeGreaterThan(0);
  });

  it('TC5d: rn-no-source has no .ts/.tsx/.js/.jsx outside ios/, android/ and dot-folders', async () => {
    const files = await listTree(path.join(FIXTURES_DIR, 'rn-no-source'));
    const source = files.filter(
      (f) => /\.(ts|tsx|js|jsx)$/.test(f) && !/^(ios|android)\//.test(f) && !f.split('/').some((seg) => seg.startsWith('.')),
    );
    expect(source).toEqual([]);
    expect(files.some((f) => /\.(js|ts)$/.test(f))).toBe(true); // the excluded places do hold code
  });
});
