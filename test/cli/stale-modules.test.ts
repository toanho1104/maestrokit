import { afterEach, describe, expect, it } from 'vitest';
import { setupKnowledgeProject, type KnowledgeProject } from '../helpers/knowledge-project.js';
import { runCli } from '../helpers/run-cli.js';
import { removeDir } from '../helpers/temp.js';

// script-fixes: `maestrokit stale [modules...]` (BR1–BR3).
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(files: Record<string, string>): Promise<KnowledgeProject> {
  const p = await setupKnowledgeProject(files);
  cleanup.push(p.root);
  return p;
}
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');

/** notes a, b, c — each with a CHANGED file */
async function threeStale(): Promise<KnowledgeProject> {
  const p = await project({ 'a/one.ts': 'a\n', 'b/one.ts': 'b\n', 'c/one.ts': 'c\n' });
  for (const m of ['a', 'b', 'c']) await p.note(m, [`${m}/one.ts`]);
  for (const m of ['a', 'b', 'c']) await p.write(`${m}/one.ts`, `${m} changed\n`);
  return p;
}

describe('maestrokit stale <modules> (script-fixes BR1, AC1)', () => {
  it('AC1: `stale b a` → only the b line, then the a line; exit 0', async () => {
    const p = await threeStale();
    const r = await runCli(['stale', 'b', 'a'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(lines(r.stdout)).toEqual(['b: CHANGED b/one.ts', 'a: CHANGED a/one.ts']);
  });

  it('AC1: `stale b a --json` → modules [b, a]', async () => {
    const p = await threeStale();
    const r = await runCli(['stale', 'b', 'a', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const data = JSON.parse(r.stdout) as { modules: { module: string }[] };
    expect(data.modules.map((m) => m.module)).toEqual(['b', 'a']);
  });

  it('AC1: `stale a a` → one a line', async () => {
    const p = await threeStale();
    const r = await runCli(['stale', 'a', 'a'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(lines(r.stdout)).toEqual(['a: CHANGED a/one.ts']);
  });

  it('BR1: `stale` without names still lists every stale module', async () => {
    const p = await threeStale();
    const r = await runCli(['stale'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(lines(r.stdout)).toEqual(['a: CHANGED a/one.ts', 'b: CHANGED b/one.ts', 'c: CHANGED c/one.ts']);
  });

  it('BR1: --help shows [modules...]', async () => {
    const p = await project({ 'src/a.ts': 'a\n' });
    const r = await runCli(['stale', '--help'], { cwd: p.dir });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain('[modules...]');
  });
});

describe('maestrokit stale <module> — DEP-CHANGED and NEW (script-fixes AC2, AC3)', () => {
  it('AC2: y (note b) changed → `stale a` shows `a: DEP-CHANGED src/x.ts`, no b line', async () => {
    const p = await project({ 'src/x.ts': "import { y } from './y';\nexport const x = y;\n", 'src/y.ts': 'export const y = 1;\n' });
    await p.note('a', ['src/x.ts']);
    await p.note('b', ['src/y.ts']);
    await p.write('src/y.ts', 'export const y = 2;\n');
    const r = await runCli(['stale', 'a'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(lines(r.stdout)).toEqual(['a: DEP-CHANGED src/x.ts']);
  });

  it('AC3: notes a and b cover src/; new src/new.ts → `stale b` shows `b: NEW src/new.ts`', async () => {
    const p = await project({ 'src/a.ts': 'a\n', 'src/b.ts': 'b\n' });
    await p.note('a', ['src/a.ts']);
    await p.note('b', ['src/b.ts']);
    await p.write('src/new.ts', 'n\n');
    const r = await runCli(['stale', 'b'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(lines(r.stdout)).toEqual(['b: NEW src/new.ts']);
  });
});

describe('maestrokit stale <unknown> (script-fixes BR3, AC4)', () => {
  it('AC4: `stale nope` → exit 2, stderr names nope and the known modules, stdout empty', async () => {
    const p = await threeStale();
    const r = await runCli(['stale', 'nope'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('unknown module "nope" — known: a, b, c');
  });

  it('AC4: `stale nope --json` → exit 2, stdout empty', async () => {
    const p = await threeStale();
    const r = await runCli(['stale', 'nope', '--json'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('unknown module "nope" — known: a, b, c');
  });

  it('BR3: a known and an unknown name → exit 2, nothing reported on stdout', async () => {
    const p = await threeStale();
    const r = await runCli(['stale', 'a', 'nope'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('"nope"');
    expect(r.stderr).toContain('known: a, b, c');
  });

  it('AC4: no knowledge tree + `stale a` → "no knowledge tree yet", exit 0', async () => {
    const p = await project({ 'src/a.ts': 'a\n' });
    const r = await runCli(['stale', 'a'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(lines(r.stdout)).toEqual(['no knowledge tree yet']);
  });
});
