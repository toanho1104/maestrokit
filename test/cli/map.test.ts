import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CODE_FIXTURE_SOURCES, setupCodeProject, type CodeProject, type MapFile } from '../helpers/code-project.js';
import { ANSI_ESCAPE, runCli } from '../helpers/run-cli.js';
import { exists, readJson, removeDir } from '../helpers/temp.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<CodeProject> {
  const p = await setupCodeProject();
  cleanup.push(p.root);
  return p;
}

describe('maestrokit map (CLI)', () => {
  it('AC2: writes .maestrokit/knowledge/map/files.json with the source files, exit 0, no colour', async () => {
    const p = await project();
    const r = await runCli(['map'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const m = await readJson<MapFile>(p.abs('.maestrokit/knowledge/map/files.json'));
    expect(m.files.map((f) => f.path)).toEqual([...CODE_FIXTURE_SOURCES]);
    expect(r.stdout + r.stderr).not.toMatch(ANSI_ESCAPE);
  });

  it('AC2: reports how many files it re-read (all, then 0, then 2 after editing two files)', async () => {
    const p = await project();
    const first = await runCli(['map'], { cwd: p.dir });
    expect(first.stdout).toContain(String(CODE_FIXTURE_SOURCES.length));
    const second = await runCli(['map', '--json'], { cwd: p.dir });
    expect(Object.values(JSON.parse(second.stdout) as Record<string, unknown>)).toContain(0);
    await p.write('src/utils/format.ts', 'export const changed = 1;\n');
    await p.write('src/lib/storage.js', 'export const changed = 2;\n');
    const third = await runCli(['map', '--json'], { cwd: p.dir });
    expect(third.exitCode, third.stderr).toBe(0);
    expect(Object.values(JSON.parse(third.stdout) as Record<string, unknown>)).toContain(2);
  });

  it('AC8 (BR9): --json → one JSON object on stdout', async () => {
    const p = await project();
    const r = await runCli(['map', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.trim().split('\n')).toHaveLength(1);
    const data: unknown = JSON.parse(r.stdout);
    expect(typeof data === 'object' && data !== null && !Array.isArray(data)).toBe(true);
  });

  it('BR9: --knowledge <dir> writes <dir>/map/files.json', async () => {
    const p = await project();
    const r = await runCli(['map', '--knowledge', 'docs/dev/knowledge'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(p.dir, 'docs', 'dev', 'knowledge', 'map', 'files.json'))).toBe(true);
    expect(await exists(p.abs('.maestrokit/knowledge/map/files.json'))).toBe(false);
  });

  it('plan Errors: invalid tsconfig.json → still exit 0, a warning on stderr names tsconfig.json', async () => {
    const p = await project();
    await p.write('tsconfig.json', '{ "compilerOptions": ');
    const r = await runCli(['map'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stderr).toContain('tsconfig.json');
  });

  it('plan Errors: unknown flag → exit 2', async () => {
    const p = await project();
    const r = await runCli(['map', '--bogus'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--bogus');
  });

  it('BR9: --help lists map, where, check-structure; map --help names --json and --knowledge', async () => {
    const p = await project();
    const top = await runCli(['--help'], { cwd: p.dir });
    for (const c of ['map', 'where', 'check-structure']) expect(top.stdout).toContain(c);
    const help = await runCli(['map', '--help'], { cwd: p.dir });
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain('--json');
    expect(help.stdout).toContain('--knowledge');
  });
});
