import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '../../src/commands/verify.js';
import { runVerify } from '../../src/core/verify.js';
import { createTestIo } from '../helpers/io.js';
import { removeDir } from '../helpers/temp.js';
import {
  LOCKFILES,
  PASSING_SCRIPTS,
  pathWith,
  setupVerifyProject,
  step,
  type VerifyProject,
  type VerifyProjectOptions,
} from '../helpers/verify-project.js';

// Fake npm/pnpm/yarn/bun shims go first on PATH, so the test proves which manager ran
// without needing any of them installed (plan Risks: no npm install). Restored after each test.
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
const verify = (cwd: string) => runVerify({ cwd, signal: new AbortController().signal });

describe('runVerify — order and manager (BR1, AC1)', () => {
  it('AC1: passing scripts → three pass steps in order typecheck, lint, test; ok; CI=true', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const r = await verify(p.dir);
    expect(r.ok).toBe(true);
    expect(r.steps.map((s) => [s.name, s.status, s.exitCode])).toEqual([
      ['typecheck', 'pass', 0],
      ['lint', 'pass', 0],
      ['test', 'pass', 0],
    ]);
    expect(await p.steps()).toEqual(['typecheck CI=true', 'lint CI=true', 'test CI=true']);
  });

  it('AC1: no lockfile → npm runs the scripts', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const r = await verify(p.dir);
    const calls = await p.managerCalls();
    expect(calls).toHaveLength(3);
    for (const c of calls) expect(c).toMatch(/^npm /);
    for (const s of r.steps) expect(s.command).toMatch(new RegExp(`^npm\\b.*\\b${s.name}\\b`));
  });

  it.each(Object.entries(LOCKFILES))('AC1: %s lockfile (%s) → that manager runs every script', async (manager, lockfile) => {
    const p = await project({ scripts: PASSING_SCRIPTS, lockfile });
    const r = await verify(p.dir);
    expect(r.ok).toBe(true);
    const calls = await p.managerCalls();
    expect(calls.map((c) => c.split(' ')[0])).toEqual([manager, manager, manager]);
    expect(calls.map((c, i) => c.split(' ').includes(['typecheck', 'lint', 'test'][i]!))).toEqual([true, true, true]);
    for (const s of r.steps) expect(s.command).toMatch(new RegExp(`^${manager}\\b.*\\b${s.name}\\b`));
    expect(await p.steps()).toEqual(['typecheck CI=true', 'lint CI=true', 'test CI=true']);
  });
});

describe('runVerify — failures (BR3, AC2)', () => {
  it('AC2: failing test → fail with its exit code and the last 15 output lines; ok false', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, test: step('test', 3, 30) } });
    const r = await verify(p.dir);
    expect(r.ok).toBe(false);
    const t = r.steps.find((s) => s.name === 'test');
    expect(t).toMatchObject({ status: 'fail', exitCode: 3 });
    const expected = Array.from({ length: 15 }, (_, i) => `test-out-${String(i + 16).padStart(2, '0')}`);
    expect(t?.tail.map((l) => l.trim())).toEqual(expected);
  });

  it('AC2: tail drops empty lines and is shorter when output is short', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, test: step('test', 1, 3) } });
    const r = await verify(p.dir);
    const t = r.steps.find((s) => s.name === 'test');
    expect(t?.tail.map((l) => l.trim())).toEqual(['test-out-01', 'test-out-02', 'test-out-03']);
    for (const l of t?.tail ?? []) expect(l.trim()).not.toBe('');
  });

  it('AC2: a failing typecheck does not stop lint and test', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, typecheck: step('typecheck', 2, 1) } });
    const r = await verify(p.dir);
    expect(r.ok).toBe(false);
    expect(r.steps.map((s) => [s.name, s.status, s.exitCode])).toEqual([
      ['typecheck', 'fail', 2],
      ['lint', 'pass', 0],
      ['test', 'pass', 0],
    ]);
    expect(await p.steps()).toEqual(['typecheck CI=true', 'lint CI=true', 'test CI=true']);
  });
});

describe('runVerify — fallbacks (BR2, AC3)', () => {
  const STACK = { typecheck: step('typecheck-fb'), test_all: step('test-fb'), lint: 'node step.js lint-fb {files}', test_related: 'node step.js related {files}' };

  it('AC3: no lint script, no stack.yaml → lint skipped (command null, exitCode null, empty tail), ok', async () => {
    const p = await project({ scripts: { typecheck: PASSING_SCRIPTS.typecheck!, test: PASSING_SCRIPTS.test! } });
    const r = await verify(p.dir);
    expect(r.ok).toBe(true);
    // AC10 (spec 2026-11-30-verify-baseline) adds failures/preExisting/parsed; the old fields must stay.
    expect(r.steps.find((s) => s.name === 'lint')).toMatchObject({ name: 'lint', command: null, status: 'skipped', exitCode: null, tail: [] });
    expect(await p.steps()).toEqual(['typecheck CI=true', 'test CI=true']);
  });

  it('AC3: missing typecheck script → stack.yaml commands.typecheck runs', async () => {
    const p = await project({ scripts: { lint: PASSING_SCRIPTS.lint!, test: PASSING_SCRIPTS.test! }, stackCommands: STACK });
    const r = await verify(p.dir);
    const tc = r.steps.find((s) => s.name === 'typecheck');
    expect(tc).toMatchObject({ status: 'pass', exitCode: 0 });
    expect(tc?.command).toContain('typecheck-fb');
    expect(await p.steps()).toEqual(['typecheck-fb CI=true', 'lint CI=true', 'test CI=true']);
  });

  it('AC3: missing test script → stack.yaml commands.test_all runs (not test_related)', async () => {
    const p = await project({ scripts: { typecheck: PASSING_SCRIPTS.typecheck!, lint: PASSING_SCRIPTS.lint! }, stackCommands: STACK });
    const r = await verify(p.dir);
    expect(r.steps.find((s) => s.name === 'test')?.command).toContain('test-fb');
    expect(await p.steps()).toEqual(['typecheck CI=true', 'lint CI=true', 'test-fb CI=true']);
  });

  it('AC3: missing lint script and stack lint needs {files} → lint skipped', async () => {
    const p = await project({ scripts: { typecheck: PASSING_SCRIPTS.typecheck!, test: PASSING_SCRIPTS.test! }, stackCommands: STACK });
    const r = await verify(p.dir);
    expect(r.steps.find((s) => s.name === 'lint')).toMatchObject({ status: 'skipped', command: null });
    expect(await p.steps()).not.toContain('lint-fb CI=true');
  });

  it('AC3: a failing fallback command fails the step', async () => {
    const p = await project({ scripts: { lint: PASSING_SCRIPTS.lint!, test: PASSING_SCRIPTS.test! }, stackCommands: { ...STACK, typecheck: step('typecheck-fb', 4, 2) } });
    const r = await verify(p.dir);
    expect(r.ok).toBe(false);
    expect(r.steps.find((s) => s.name === 'typecheck')).toMatchObject({ status: 'fail', exitCode: 4 });
  });

  it('AC3: a package.json script wins over stack.yaml', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS, stackCommands: STACK });
    await verify(p.dir);
    expect(await p.steps()).toEqual(['typecheck CI=true', 'lint CI=true', 'test CI=true']);
  });

  it('AC3: no scripts and no stack.yaml → all three skipped, ok', async () => {
    const p = await project({ scripts: {} });
    const r = await verify(p.dir);
    expect(r.ok).toBe(true);
    expect(r.steps.map((s) => [s.name, s.status])).toEqual([
      ['typecheck', 'skipped'],
      ['lint', 'skipped'],
      ['test', 'skipped'],
    ]);
  });

  it('plan Errors: invalid package.json → INVALID_MANIFEST', async () => {
    const p = await project({ manifestText: '{ not json' });
    await expect(verify(p.dir)).rejects.toMatchObject({ code: 'INVALID_MANIFEST' });
  });
});

// spec 2026-11-30-code-map, BR8 (F1, F3)
describe('verify — F1: invalid package.json hint names verify (code-map BR8, AC7)', () => {
  it('AC7 F1: the INVALID_MANIFEST hint says "Fix package.json, then run maestrokit verify again."', async () => {
    const p = await project({ manifestText: '{ not json' });
    await expect(verify(p.dir)).rejects.toMatchObject({ code: 'INVALID_MANIFEST', hint: 'Fix package.json, then run maestrokit verify again.' });
  });
});

// `node hang.js <name>` logs like step.js, then waits until a `release` file exists (at most 10 s), then exits 0.
const HANG_JS = `const fs = require('node:fs');
const name = process.argv[2];
fs.appendFileSync('steps.log', name + ' CI=' + process.env.CI + '\\n');
const until = Date.now() + 10000;
const timer = setInterval(() => { if (fs.existsSync('release') || Date.now() > until) { clearInterval(timer); process.exit(0); } }, 25);
`;
async function waitFor(check: () => Promise<boolean>, ms = 10_000): Promise<void> {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('verify — F3: Ctrl-C stops the run (code-map BR8, AC7)', () => {
  it('AC7 F3: an already aborted signal → no step runs, the command returns 130', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const controller = new AbortController();
    controller.abort();
    const t = createTestIo(p.dir);
    const code = await verifyCommand({ cwd: p.dir, io: t.io, signal: controller.signal, json: false });
    expect(code).toBe(130);
    expect(await p.steps()).toEqual([]);
  });

  it('AC7 F3: abort during typecheck → lint and test are not run, the command returns 130', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, typecheck: 'node hang.js typecheck' } });
    await writeFile(path.join(p.dir, 'hang.js'), HANG_JS);
    const controller = new AbortController();
    const t = createTestIo(p.dir);
    const running = verifyCommand({ cwd: p.dir, io: t.io, signal: controller.signal, json: false });
    try {
      await waitFor(async () => (await p.steps()).length > 0);
      controller.abort();
    } finally {
      await writeFile(path.join(p.dir, 'release'), '');
    }
    expect(await running).toBe(130);
    expect(await p.steps()).toEqual(['typecheck CI=true']);
  });
});
