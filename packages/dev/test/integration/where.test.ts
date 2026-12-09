import { afterEach, describe, expect, it } from 'vitest';
import { buildMap, findName } from '@maestrokit/core/code-map.js';
import { setupCodeProject, type CodeProject } from '../helpers/code-project.js';
import { removeDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(typescript: boolean): Promise<CodeProject> {
  const p = await setupCodeProject({ typescript });
  cleanup.push(p.root);
  return p;
}
async function where(typescript: boolean, name: string) {
  const p = await project(typescript);
  const { map } = await buildMap({ name: maestrokit.name, cwd: p.dir });
  return findName(map, name);
}

// fixtures/code: use-auth.ts defines useAuth; features/auth/index.ts re-exports it (`export { useAuth } from`)
// and auth-types (`export * from`); login-screen imports useAuth via the barrel, profile-screen directly,
// settings-screen imports only AUTH_KEY via the barrel, format.ts names useAuth in a comment only.
describe.each([false, true])('findName (BR5, AC4) — typescript=%s', (typescript) => {
  it('AC4: where useAuth → the defining file', async () => {
    const r = await where(typescript, 'useAuth');
    expect(r.definitions).toContainEqual(expect.objectContaining({ file: 'src/features/auth/use-auth.ts' }));
    expect(r.definitions.find((d) => d.file === 'src/features/auth/use-auth.ts')?.kind).toBe('value');
  });

  it('AC4: where useAuth → a direct importer and one through features/auth/index.ts', async () => {
    const r = await where(typescript, 'useAuth');
    expect(r.importers).toContain('src/features/profile/screens/profile-screen.tsx');
    expect(r.importers).toContain('src/features/auth/screens/login-screen.tsx');
  });

  it('AC4: files that do not import useAuth are not importers (barrel user of another name, comment only, other modules)', async () => {
    const r = await where(typescript, 'useAuth');
    for (const f of ['src/features/settings/settings-screen.tsx', 'src/utils/format.ts', 'src/components/card.tsx', 'src/lib/api.ts']) {
      expect(r.importers, f).not.toContain(f);
    }
  });

  it('AC4: `export * from` barrel — AUTH_KEY importer through features/auth (../auth)', async () => {
    const r = await where(typescript, 'AUTH_KEY');
    expect(r.definitions).toContainEqual(expect.objectContaining({ file: 'src/features/auth/auth-types.ts' }));
    expect(r.importers).toContain('src/features/settings/settings-screen.tsx');
    expect(r.importers).not.toContain('src/features/profile/screens/profile-screen.tsx');
  });

  it('AC4 (BR5): import client, { get } from @/lib/api → use-auth is the only importer of get', async () => {
    const r = await where(typescript, 'get');
    expect(r.definitions).toContainEqual(expect.objectContaining({ file: 'src/lib/api.ts' }));
    expect(r.importers).toEqual(['src/features/auth/use-auth.ts']);
  });

  it('AC4 (BR5): a name exported nowhere → no definitions, no importers', async () => {
    const r = await where(typescript, 'doesNotExist');
    expect(r.definitions).toEqual([]);
    expect(r.importers).toEqual([]);
  });

  it('AC4 (BR5): a name only in a comment is not a definition (hidden)', async () => {
    const r = await where(typescript, 'hidden');
    expect(r.definitions).toEqual([]);
  });
});
