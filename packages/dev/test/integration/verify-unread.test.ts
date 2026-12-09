import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { BASELINE_FILE } from '@maestrokit/core/verify-baseline.js';
import { createTestIo } from '../helpers/io.js';
import { REPO_ROOT, removeDir } from '../helpers/temp.js';
import { pathWith, setupVerifyProject, type VerifyProject } from '../helpers/verify-project.js';
import { testPackageInfo } from '../helpers/project.js';

// script-fixes BR6 (out-of-memory case): an error line the parser did not read and the baseline did not have fails the step.
// Each script is `node emit.js <file> [code]`: prints <file> and exits <code> when it printed something, else 0.
const EMIT_JS = `const fs = require('node:fs');
const [file, code = '1'] = process.argv.slice(2);
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
process.stdout.write(text);
process.exit(text.trim() === '' ? 0 : Number(code));
`;
const SCRIPTS = { typecheck: 'node emit.js tc.txt 2', lint: 'node emit.js lint.txt 1', test: 'node emit.js test.txt 1' };
const TS_A = "src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n";
const TS_A_KEY = "typecheck|src/a.ts|TS2322|Type 'string' is not assignable to type 'number'.";
const FATAL = 'FATAL: out of memory in worker';

const cleanup: string[] = [];
let savedPath: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

type Outputs = { tc?: string; lint?: string; test?: string };
async function project(outputs: Outputs = {}): Promise<VerifyProject> {
  const p = await setupVerifyProject({ scripts: SCRIPTS });
  cleanup.push(p.root);
  process.env.PATH = pathWith(p.binDir);
  await writeFile(path.join(p.dir, 'emit.js'), EMIT_JS);
  await emit(p, outputs);
  return p;
}
async function emit(p: VerifyProject, outputs: Outputs): Promise<void> {
  for (const [key, file] of [['tc', 'tc.txt'], ['lint', 'lint.txt'], ['test', 'test.txt']] as const) {
    const text = outputs[key];
    if (text !== undefined) await writeFile(path.join(p.dir, file), text);
  }
}
const baselinePath = (p: VerifyProject): string => path.join(p.dir, ...BASELINE_FILE.split('/'));
async function run(p: VerifyProject, flags: { json?: boolean; saveBaseline?: boolean } = {}) {
  const t = createTestIo(p.dir);
  const code = await verifyCommand({ pkg: await testPackageInfo(), cwd: p.dir, io: t.io, signal: new AbortController().signal, json: flags.json === true, saveBaseline: flags.saveBaseline === true });
  return { code, stdout: t.stdout(), stderr: t.stderr() };
}
const save = (p: VerifyProject) => run(p, { saveBaseline: true });
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');

interface JsonStep { name: string; status: string; failures: unknown[]; preExisting: number; parsed: boolean; tail: string[]; unread: string[] }
async function json(p: VerifyProject): Promise<{ code: number; steps: JsonStep[] }> {
  const r = await run(p, { json: true });
  return { code: r.code, steps: (JSON.parse(r.stdout) as { steps: JsonStep[] }).steps };
}
const stepOf = (steps: JsonStep[], name: string): JsonStep => {
  const s = steps.find((x) => x.name === name);
  if (!s) throw new Error(`no step ${name}`);
  return s;
};

describe('out-of-memory case: a new unread error line fails the step (script-fixes BR6, AC7)', () => {
  it('AC7: baseline = 1 TS error (exit 2); now + FATAL line, exit 2 → `✖ typecheck (exit 2)`, tail has FATAL, exit 1', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: `${TS_A}${FATAL}\n` });
    const r = await run(p);
    expect(r.code).toBe(1);
    const out = lines(r.stdout).map((l) => l.trim());
    expect(out.some((l) => l.startsWith('✖ typecheck (exit 2)'))).toBe(true);
    expect(out).toContain(FATAL);
    expect(out).not.toContain('✔ typecheck: 1 pre-existing (ignored)');
  });

  it('AC7 (plan): --json → status fail, failures [], unread has the line', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: `${TS_A}${FATAL}\n` });
    const { code, steps } = await json(p);
    expect(code).toBe(1);
    const tc = stepOf(steps, 'typecheck');
    expect(tc).toMatchObject({ status: 'fail', failures: [] });
    expect(tc.unread).toEqual([FATAL]);
  });

  it('AC7: the same unread line already in the baseline → pass with `1 pre-existing (ignored)`, exit 0', async () => {
    const p = await project({ tc: `${TS_A}${FATAL}\n` });
    await save(p);
    const r = await run(p);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)).toContain('✔ typecheck: 1 pre-existing (ignored)');
  });

  it('BR6 (plan): the baseline stores the unread lines of the step', async () => {
    const p = await project({ tc: `${TS_A}${FATAL}\n` });
    await save(p);
    const data = JSON.parse(await readFile(baselinePath(p), 'utf8')) as { steps: Record<string, { keys: string[]; unread?: string[] }> };
    expect(data.steps.typecheck).toMatchObject({ keys: [TS_A_KEY], unread: [FATAL] });
  });

  it('plan: an unread line that differs only in digits is the same line → pass', async () => {
    const p = await project({ tc: `${TS_A}FATAL: out of memory in worker 3\n` });
    await save(p);
    await emit(p, { tc: `${TS_A}FATAL: out of memory in worker 7\n` });
    const r = await run(p);
    expect(r.code).toBe(0);
  });

  it('BR6: a different new unread error line next to a known one → fail', async () => {
    const p = await project({ tc: `${TS_A}${FATAL}\n` });
    await save(p);
    await emit(p, { tc: `${TS_A}${FATAL}\npanic: worker crashed\n` });
    const { code, steps } = await json(p);
    expect(code).toBe(1);
    expect(stepOf(steps, 'typecheck').status).toBe('fail');
  });

  it('BR6: unparsed in baseline and now, plus a new error line → fail with the tail', async () => {
    const p = await project({ lint: 'lint crashed\nsome noise\n' });
    await save(p);
    await emit(p, { lint: 'lint crashed\nsome noise\nError: cannot read config\n' });
    const r = await run(p);
    expect(r.code).toBe(1);
    const out = lines(r.stdout).map((l) => l.trim());
    expect(out.some((l) => l.startsWith('✖ lint (exit 1)'))).toBe(true);
    expect(out).toContain('Error: cannot read config');
  });

  it('BR6: unparsed in both with the same error line → pass (pre-existing)', async () => {
    const p = await project({ lint: 'Error: cannot read config\n' });
    await save(p);
    const { code, steps } = await json(p);
    expect(code).toBe(0);
    expect(stepOf(steps, 'lint')).toMatchObject({ status: 'pass', preExisting: 1 });
  });

  it('plan: a baseline step without `unread` (older file) → no check, pass as before', async () => {
    const p = await project({ tc: `${TS_A}${FATAL}\n` });
    await mkdir(path.dirname(baselinePath(p)), { recursive: true });
    await writeFile(baselinePath(p), `${JSON.stringify({ version: 1, steps: { typecheck: { failed: true, parsed: true, keys: [TS_A_KEY], exitCode: 2 } } })}\n`);
    const { code, steps } = await json(p);
    expect(code).toBe(0);
    expect(stepOf(steps, 'typecheck')).toMatchObject({ status: 'pass', preExisting: 1 });
  });

  it('plan Interfaces: every step in --json has an `unread` array; [] for a passing step', async () => {
    const p = await project({ tc: TS_A });
    const { steps } = await json(p);
    for (const s of steps) expect(Array.isArray(s.unread)).toBe(true);
    expect(stepOf(steps, 'lint').unread).toEqual([]);
  });

  it('BR6: without any baseline a step with an unread line fails as before', async () => {
    const p = await project({ tc: `${TS_A}${FATAL}\n` });
    const { code, steps } = await json(p);
    expect(code).toBe(1);
    expect(stepOf(steps, 'typecheck').status).toBe('fail');
  });
});

describe('known failures only still pass (script-fixes BR6, AC8)', () => {
  const captured = (name: string): Promise<string> => readFile(path.join(REPO_ROOT, 'fixtures', 'verify-output', name), 'utf8');

  it('AC8: a Vitest run with only its saved failing tests → pass, pre-existing', async () => {
    const p = await project({ test: await captured('vitest-fail.txt') });
    await save(p);
    const { code, steps } = await json(p);
    expect(code).toBe(0);
    expect(stepOf(steps, 'test')).toMatchObject({ status: 'pass', preExisting: 2 });
  });

  it('AC8: a Jest run with only its saved failing tests → pass', async () => {
    const p = await project({ test: await captured('jest-fail.txt') });
    await save(p);
    const { code, steps } = await json(p);
    expect(code).toBe(0);
    expect(stepOf(steps, 'test').status).toBe('pass');
  });

  it('AC8 (plan Risks): a failing test whose detail has `Error:` lines, saved and unchanged → pass', async () => {
    const out = ' FAIL  src/a.test.ts > a > b\nError: expected 1 to be 2\n    at src/a.test.ts:3:5\n';
    const p = await project({ test: out });
    await save(p);
    const { code, steps } = await json(p);
    expect(code).toBe(0);
    expect(stepOf(steps, 'test')).toMatchObject({ status: 'pass', preExisting: 1 });
  });

  it('AC8: tsc output with only the saved errors → `✔ typecheck: 1 pre-existing (ignored)`', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    const r = await run(p);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)).toContain('✔ typecheck: 1 pre-existing (ignored)');
  });
});

describe('fixing a known failure never fails a step (script-fixes BR6, AC8)', () => {
  const ESL = (n: number): string => {
    const rows = ["  1:7  error  'x' is assigned a value but never used  no-unused-vars", "  2:7  error  'y' is assigned a value but never used  no-unused-vars"].slice(0, n);
    const summary = n === 1 ? '✖ 1 problem (1 error, 0 warnings)' : `✖ ${String(n)} problems (${String(n)} errors, 0 warnings)`;
    return `\n${path.join('src', 'a.ts')}\n${rows.join('\n')}\n\n${summary}\n`;
  };

  it('AC8: ESLint baseline 2 errors, one fixed (summary turns singular "1 error") → lint still passes', async () => {
    const p = await project({ lint: ESL(2) });
    await save(p);
    await emit(p, { lint: ESL(1) });
    const { code, steps } = await json(p);
    expect(stepOf(steps, 'lint')).toMatchObject({ status: 'pass', preExisting: 1 });
    expect(code).toBe(0);
  });
});
