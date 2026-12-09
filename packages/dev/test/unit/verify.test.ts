import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { createTestIo } from '../helpers/io.js';
import { removeDir } from '../helpers/temp.js';
import { PASSING_SCRIPTS, pathWith, setupVerifyProject, step, type VerifyProject, type VerifyProjectOptions } from '../helpers/verify-project.js';
import { testPackageInfo } from '../helpers/project.js';

// verifyCommand output and exit code (BR3, BR6) with fake manager shims on PATH (restored after each test).
const cleanup: string[] = [];
let savedPath: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(options: VerifyProjectOptions): Promise<VerifyProject> {
  const p = await setupVerifyProject(options);
  cleanup.push(p.root);
  process.env.PATH = pathWith(p.binDir);
  return p;
}
async function run(p: VerifyProject, json = false) {
  const out = createTestIo(p.dir);
  const code = await verifyCommand({ pkg: await testPackageInfo(), cwd: p.dir, io: out.io, signal: new AbortController().signal, json });
  return { code, stdout: out.stdout().replace(/\r\n/g, '\n'), stderr: out.stderr() };
}
const lines = (text: string): string[] => text.split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');

describe('verifyCommand — text (BR3)', () => {
  it('AC1: all pass → exactly three ✔ lines in order, exit 0', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const r = await run(p);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)).toEqual(['✔ typecheck', '✔ lint', '✔ test']);
  });

  it('AC2: failing test → "✖ test (exit 3)" then its last 15 lines, exit 1', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, test: step('test', 3, 30) } });
    const r = await run(p);
    expect(r.code).toBe(1);
    const out = lines(r.stdout);
    expect(out.slice(0, 3)).toEqual(['✔ typecheck', '✔ lint', '✖ test (exit 3)']);
    const tail = out.slice(3).map((l) => l.trim());
    expect(tail).toEqual(Array.from({ length: 15 }, (_, i) => `test-out-${String(i + 16).padStart(2, '0')}`));
  });

  it('AC2: two failing steps → each ✖ line followed by its own tail; the passing step still runs', async () => {
    const p = await project({ scripts: { typecheck: step('typecheck', 2, 2), lint: step('lint'), test: step('test', 5, 1) } });
    const r = await run(p);
    expect(r.code).toBe(1);
    expect(lines(r.stdout).map((l) => l.trim())).toEqual(['✖ typecheck (exit 2)', 'typecheck-out-01', 'typecheck-out-02', '✔ lint', '✖ test (exit 5)', 'test-out-01']);
  });

  // Changed in stack-free core: a step with no command prints the "no command" line.
  it('AC3: skipped lint → "– lint: no command — set commands.lint in .maestrokit/config.yml", exit 0', async () => {
    const p = await project({ scripts: { typecheck: PASSING_SCRIPTS.typecheck!, test: PASSING_SCRIPTS.test! } });
    const r = await run(p);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)).toEqual(['✔ typecheck', '– lint: no command — set commands.lint in .maestrokit/config.yml', '✔ test']);
  });

  it('BR6: no colour without a TTY', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, test: step('test', 1, 1) } });
    const r = await run(p);
    expect(r.stdout + r.stderr).not.toMatch(new RegExp(`${String.fromCharCode(0x1b)}\\[`));
  });
});

describe('verifyCommand --json (BR6, AC4)', () => {
  it('AC4: one JSON object on stdout with steps[{name, command, status, exitCode, tail}] and ok', async () => {
    const p = await project({ scripts: { typecheck: PASSING_SCRIPTS.typecheck!, test: step('test', 3, 20) } });
    const r = await run(p, true);
    expect(r.code).toBe(1);
    const data = JSON.parse(r.stdout) as { ok: boolean; steps: Record<string, unknown>[] };
    expect(data.ok).toBe(false);
    // AC10 (verify baseline) adds failures/preExisting/parsed; the old fields must stay.
    for (const s of data.steps) expect(Object.keys(s)).toEqual(expect.arrayContaining(['command', 'exitCode', 'name', 'status', 'tail']));
    expect(data.steps[0]).toMatchObject({ name: 'typecheck', status: 'pass', exitCode: 0 });
    expect(data.steps[1]).toMatchObject({ name: 'lint', command: null, status: 'skipped', exitCode: null, tail: [] });
    expect(data.steps[2]).toMatchObject({ name: 'test', status: 'fail', exitCode: 3 });
    expect((data.steps[2]?.tail as string[]).map((l) => l.trim())).toEqual(Array.from({ length: 15 }, (_, i) => `test-out-${String(i + 6).padStart(2, '0')}`));
    for (const s of data.steps) if (s.status !== 'skipped') expect(typeof s.command).toBe('string');
  });

  it('AC4: all pass → ok true, exit 0, nothing but JSON on stdout', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const r = await run(p, true);
    expect(r.code).toBe(0);
    expect(r.stdout.trim().startsWith('{')).toBe(true);
    expect((JSON.parse(r.stdout) as { ok: boolean }).ok).toBe(true);
  });
});
