import { rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupKnowledgeProject, type KnowledgeProject } from '../helpers/knowledge-project.js';
import { ANSI_ESCAPE, runCli } from '../helpers/run-cli.js';
import { removeDir } from '../helpers/temp.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<KnowledgeProject> {
  const p = await setupKnowledgeProject({ 'src/a.ts': 'a\n', 'src/b.ts': 'b\n', 'lib/x.ts': 'x\n' });
  cleanup.push(p.root);
  return p;
}

describe('maestrokit stale (CLI)', () => {
  it('AC6: no knowledge folder → "no knowledge tree yet", exit 0', async () => {
    const p = await project();
    const r = await runCli(['stale'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('no knowledge tree yet');
  });

  it('AC5: all fresh → "knowledge is up to date (2 notes)", exit 0', async () => {
    const p = await project();
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.note('lib', ['lib/x.ts']);
    const r = await runCli(['stale'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('knowledge is up to date (2 notes)');
  });

  it('AC6: CHANGED, MISSING and NEW each named with their file, exit 0, no colour', async () => {
    const p = await project();
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.note('lib', ['lib/x.ts']);
    await p.write('src/a.ts', 'changed\n');
    await rm(path.join(p.dir, 'src', 'b.ts'));
    await p.write('lib/y.ts', 'y\n');
    const r = await runCli(['stale'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const out = r.stdout.replace(/\r\n/g, '\n');
    expect(out).toMatch(/CHANGED.*src\/a\.ts/);
    expect(out).toMatch(/MISSING.*src\/b\.ts/);
    expect(out).toMatch(/NEW.*lib\/y\.ts/);
    expect(out).toContain('core');
    expect(out).toContain('lib');
    expect(out).not.toContain('up to date');
    expect(r.stdout + r.stderr).not.toMatch(ANSI_ESCAPE);
  });

  it('AC6: --knowledge <dir> reads that folder', async () => {
    const p = await project();
    await p.note('core', ['src/a.ts', 'src/b.ts'], { knowledgeDir: 'docs/dev/knowledge' });
    const r = await runCli(['stale', '--knowledge', 'docs/dev/knowledge'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('knowledge is up to date (1');
  });

  it('AC7: --json → { notes, modules[{module, changed, missing, new}], fresh } only on stdout', async () => {
    const p = await project();
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    await p.write('src/a.ts', 'changed\n');
    const r = await runCli(['stale', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const data = JSON.parse(r.stdout) as { notes: number; fresh: boolean; modules: { module: string; changed: string[]; missing: string[]; new: string[] }[] };
    expect(data.notes).toBe(1);
    expect(data.fresh).toBe(false);
    const core = data.modules.find((m) => m.module === 'core' || m.module === 'core.md');
    expect(core).toMatchObject({ changed: ['src/a.ts'], missing: [], new: [] });
    for (const m of data.modules) expect(Object.keys(m).sort()).toEqual(expect.arrayContaining(['changed', 'missing', 'module', 'new']));
  });

  it('AC7: --json with no knowledge folder → notes 0, modules [], exit 0', async () => {
    const p = await project();
    const r = await runCli(['stale', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const data = JSON.parse(r.stdout) as { notes: number; modules: unknown[] };
    expect(data.notes).toBe(0);
    expect(data.modules).toEqual([]);
  });

  it('BR6: unknown flag → exit 2', async () => {
    const p = await project();
    const r = await runCli(['stale', '--bogus'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--bogus');
  });
});

describe('maestrokit stale — DEP-CHANGED (code-map BR7, AC6)', () => {
  async function depProject(): Promise<KnowledgeProject> {
    const p = await setupKnowledgeProject({
      'tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } } }\n',
      'src/lib/api.ts': 'export const api = 1;\n',
      'src/features/auth/use-auth.ts': "import { api } from '@/lib/api';\nexport const useAuth = () => api;\n",
    });
    cleanup.push(p.root);
    await p.note('lib', ['src/lib/api.ts']);
    await p.note('auth', ['src/features/auth/use-auth.ts']);
    await p.write('src/lib/api.ts', 'export const api = 2;\n');
    return p;
  }

  it('AC6: "DEP-CHANGED src/features/auth/use-auth.ts" on the auth line, exit 0', async () => {
    const p = await depProject();
    const r = await runCli(['stale'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const auth = r.stdout.replace(/\r\n/g, '\n').split('\n').find((l) => l.startsWith('auth'));
    expect(auth).toContain('DEP-CHANGED src/features/auth/use-auth.ts');
    expect(r.stdout).toMatch(/CHANGED src\/lib\/api\.ts/);
  });

  it('AC6: --json → depChanged per module', async () => {
    const p = await depProject();
    const r = await runCli(['stale', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const data = JSON.parse(r.stdout) as { modules: { module: string; depChanged: string[] }[] };
    expect(data.modules.find((m) => m.module === 'auth' || m.module === 'auth.md')?.depChanged).toEqual(['src/features/auth/use-auth.ts']);
    expect(data.modules.find((m) => m.module === 'lib' || m.module === 'lib.md')?.depChanged).toEqual([]);
  });
});
