import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { BASELINE_FILE, readBaseline, writeBaseline } from '@maestrokit/core/verify-baseline.js';
import { runVerify } from '@maestrokit/core/verify.js';
import { createTestIo } from '../helpers/io.js';
import { editManifest, exists, removeDir } from '../helpers/temp.js';
import { pathWith, setupVerifyProject, type VerifyProject } from '../helpers/verify-project.js';
import { maestrokit } from '../../src/edition.js';
import { testPackageInfo } from '../helpers/project.js';

// verify baseline. Each step script is `node emit.js <file> [code]`: prints <file> (if any)
// and exits <code> when it printed something, else 0 — so a test changes a step's output by rewriting a file.
const EMIT_JS = `const fs = require('node:fs');
const [file, code = '1'] = process.argv.slice(2);
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
process.stdout.write(text);
process.exit(text.trim() === '' ? 0 : Number(code));
`;
const SCRIPTS = { typecheck: 'node emit.js tc.txt 2', lint: 'node emit.js lint.txt 1', test: 'node emit.js test.txt 1' };

const TS_A = "src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n";
const TS_A_KEY = "typecheck|src/a.ts|TS2322|Type 'string' is not assignable to type 'number'.";
const TS_B = "src/b.ts(10,1): error TS2304: Cannot find name 'foo'.\n";

const cleanup: string[] = [];
let savedPath: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function project(outputs: { tc?: string; lint?: string; test?: string } = {}): Promise<VerifyProject> {
  const p = await setupVerifyProject({ scripts: SCRIPTS });
  cleanup.push(p.root);
  process.env.PATH = pathWith(p.binDir);
  await writeFile(path.join(p.dir, 'emit.js'), EMIT_JS);
  await emit(p, outputs);
  return p;
}
async function emit(p: VerifyProject, outputs: { tc?: string; lint?: string; test?: string }): Promise<void> {
  for (const [key, file] of [['tc', 'tc.txt'], ['lint', 'lint.txt'], ['test', 'test.txt']] as const) {
    const text = outputs[key];
    if (text !== undefined) await writeFile(path.join(p.dir, file), text);
  }
}
const baselinePath = (p: VerifyProject): string => path.join(p.dir, ...BASELINE_FILE.split('/'));
const signal = (): AbortSignal => new AbortController().signal;

async function run(p: VerifyProject, flags: { json?: boolean; saveBaseline?: boolean } = {}) {
  const t = createTestIo(p.dir);
  const code = await verifyCommand({ pkg: await testPackageInfo(), cwd: p.dir, io: t.io, signal: signal(), json: flags.json === true, saveBaseline: flags.saveBaseline === true });
  return { code, stdout: t.stdout(), stderr: t.stderr() };
}
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');
const save = (p: VerifyProject) => run(p, { saveBaseline: true });

interface JsonStep { name: string; status: string; exitCode: number | null; command: string | null; tail: string[]; failures: { file: string; line: number | null; code: string; message: string }[]; preExisting: number; parsed: boolean }
interface JsonReport { ok: boolean; interrupted: boolean; baseline: boolean; warning: string | null; steps: JsonStep[] }
async function json(p: VerifyProject): Promise<{ code: number; data: JsonReport }> {
  const r = await run(p, { json: true });
  return { code: r.code, data: JSON.parse(r.stdout) as JsonReport };
}
const stepOf = (d: JsonReport, name: string): JsonStep => {
  const s = d.steps.find((x) => x.name === name);
  if (!s) throw new Error(`no step ${name}`);
  return s;
};

describe('verify --save-baseline (BR1, AC1)', () => {
  it('AC1: a failing tsc error → baseline file holds its key; exit 0', async () => {
    const p = await project({ tc: TS_A });
    const r = await save(p);
    expect(r.code).toBe(0);
    const data = JSON.parse(await readFile(baselinePath(p), 'utf8')) as { version: number; steps: Record<string, { failed: boolean; parsed: boolean; keys: string[] }> };
    expect(data.version).toBe(1);
    // script-fixes plan: a failed step also stores its unread error lines ([] here)
    expect(data.steps.typecheck).toEqual({ failed: true, parsed: true, keys: [TS_A_KEY], exitCode: 2, unread: [] });
  });

  it('AC1 (plan Errors): prints `Baseline saved: N failures (.maestrokit/verify-baseline.json)`', async () => {
    const p = await project({ tc: TS_A + TS_B });
    const r = await save(p);
    expect(r.stdout).toMatch(/Baseline saved: 2 failures \(\.maestrokit\/verify-baseline\.json\)/);
  });

  it('BR1: overwrites an existing baseline', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_B });
    await save(p);
    const data = JSON.parse(await readFile(baselinePath(p), 'utf8')) as { steps: Record<string, { keys: string[] }> };
    expect(data.steps.typecheck?.keys).toEqual(["typecheck|src/b.ts|TS2304|Cannot find name 'foo'."]);
  });

  it('BR1: passing steps are saved as not failed; exit 0', async () => {
    const p = await project();
    expect((await save(p)).code).toBe(0);
    const data = JSON.parse(await readFile(baselinePath(p), 'utf8')) as { steps: Record<string, { failed: boolean; keys: string[] }> };
    expect(data.steps.typecheck).toMatchObject({ failed: false, keys: [] });
  });

  it('Ctrl-C (aborted signal) → exit 130 and no baseline written', async () => {
    const p = await project({ tc: TS_A });
    const c = new AbortController();
    c.abort();
    const t = createTestIo(p.dir);
    const code = await verifyCommand({ pkg: await testPackageInfo(), cwd: p.dir, io: t.io, signal: c.signal, json: false, saveBaseline: true });
    expect(code).toBe(130);
    expect(await exists(baselinePath(p))).toBe(false);
  });

  it('plan Errors: writeBaseline returns the number of failures saved', async () => {
    const p = await project({ tc: TS_A + TS_B, lint: '\n/x\n' });
    const report = await runVerify({ name: maestrokit.name, cwd: p.dir, signal: signal(), useBaseline: false });
    const n = await writeBaseline(p.dir, report, null);
    expect(n).toBe(2);
    const { baseline, warning } = await readBaseline(p.dir, maestrokit.name);
    expect(warning).toBeNull();
    expect(baseline?.steps.typecheck?.keys).toHaveLength(2);
    expect(baseline?.steps.lint).toMatchObject({ failed: true, parsed: false, keys: [] });
  });
});

describe('verify against the baseline (BR2–BR4, AC2–AC5)', () => {
  it('AC2: unchanged code → exit 0 and `typecheck: 1 pre-existing (ignored)`', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    const r = await run(p);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)).toContain('✔ typecheck: 1 pre-existing (ignored)');
  });

  it('AC2: the step is `pass` with preExisting 1, no failures; report ok, baseline true', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    const { code, data } = await json(p);
    expect(code).toBe(0);
    expect(data.ok).toBe(true);
    expect(data.baseline).toBe(true);
    expect(stepOf(data, 'typecheck')).toMatchObject({ status: 'pass', preExisting: 1, failures: [] });
  });

  it('AC3: a new tsc error in another file → exit 1, only the new error listed', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_A + TS_B });
    const r = await run(p);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("src/b.ts(10): TS2304 — Cannot find name 'foo'.");
    expect(r.stdout).not.toContain('src/a.ts');
    expect(lines(r.stdout).some((l) => l.startsWith('✖ typecheck'))).toBe(true);
  });

  it('AC3: --json lists only the new failure and counts the old one', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_A + TS_B });
    const { code, data } = await json(p);
    expect(code).toBe(1);
    expect(data.ok).toBe(false);
    const tc = stepOf(data, 'typecheck');
    expect(tc.status).toBe('fail');
    expect(tc.preExisting).toBe(1);
    expect(tc.failures).toEqual([{ file: 'src/b.ts', line: 10, code: 'TS2304', message: "Cannot find name 'foo'." }]);
  });

  it('AC4: the same error moved down 5 lines → still pre-existing, exit 0', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_A.replace('(3,7)', '(8,7)') });
    const r = await run(p);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)).toContain('✔ typecheck: 1 pre-existing (ignored)');
  });

  it('AC5: the same error text once more in the same file → 1 new, exit 1', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_A + TS_A.replace('(3,7)', '(20,7)') });
    const { code, data } = await json(p);
    expect(code).toBe(1);
    const tc = stepOf(data, 'typecheck');
    expect(tc.failures).toHaveLength(1);
    expect(tc.preExisting).toBe(1);
  });

  it('BR4: a fixed pre-existing error does not fail the step', async () => {
    const p = await project({ tc: TS_A + TS_B });
    await save(p);
    await emit(p, { tc: TS_B });
    expect((await run(p)).code).toBe(0);
  });
});

describe('new failures next to pre-existing ones (step 5 F1)', () => {
  it('F1: baseline has a failing test; a new test file that fails to load → exit 1', async () => {
    const OLD = ' FAIL  src/old.test.ts > old > broken\nAssertionError: x\n';
    const p = await project({ test: OLD });
    await save(p);
    await emit(p, { test: `${OLD}\n FAIL  src/new.test.ts [ src/new.test.ts ]\nError: Cannot find module './feature.js'\n` });
    const { code, data } = await json(p);
    expect(code).toBe(1);
    expect(stepOf(data, 'test').status).toBe('fail');
    expect(stepOf(data, 'test').failures.map((f) => f.file)).toEqual(['src/new.test.ts']);
  });
});

describe('unparsed failures (BR6, AC7)', () => {
  const BOOM = Array.from({ length: 20 }, (_, i) => `boom-${String(i + 1).padStart(2, '0')}`).join('\n') + '\n';

  it('AC7: baseline failed unparsed, now fails unparsed → pre-existing, exit 0', async () => {
    const p = await project({ lint: BOOM });
    await save(p);
    const { code, data } = await json(p);
    expect(code).toBe(0);
    expect(stepOf(data, 'lint').status).toBe('pass');
    expect(stepOf(data, 'lint').parsed).toBe(false);
  });

  it('AC7: baseline passed, now fails unparsed → failure with the last 15 lines', async () => {
    const p = await project();
    await save(p);
    await emit(p, { lint: BOOM });
    const r = await run(p);
    expect(r.code).toBe(1);
    const out = lines(r.stdout).map((l) => l.trim());
    expect(out).toContain('boom-20');
    expect(out).toContain('boom-06');
    expect(out).not.toContain('boom-05');
  });

  it('BR6: baseline failed with parsed errors, now fails unparsed → failure', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: 'tsc crashed\n' });
    const { code, data } = await json(p);
    expect(code).toBe(1);
    expect(stepOf(data, 'typecheck')).toMatchObject({ status: 'fail', parsed: false });
  });
});

describe('no tests (BR7, AC8)', () => {
  const JEST = 'No tests found, exiting with code 1\nRun with `--passWithNoTests` to exit with code 0\n';
  const VITEST = '\n RUN  v3.2.4 /x\n\nNo test files found, exiting with code 1\n';

  it.each([
    ['Jest', JEST],
    ['Vitest', VITEST],
  ])('AC8: %s "no tests", no baseline → `– test no tests`, exit 0', async (_tool, out) => {
    const p = await project({ test: out });
    const r = await run(p);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)).toContain('– test no tests');
  });

  it('AC8: with a baseline too → status no-tests, exit 0', async () => {
    const p = await project({ test: JEST });
    await save(p);
    const { code, data } = await json(p);
    expect(code).toBe(0);
    expect(stepOf(data, 'test').status).toBe('no-tests');
  });

  it('BR7: "no tests" plus a failed test → not no-tests; a failure', async () => {
    const p = await project({ test: `${VITEST} FAIL  src/a.test.ts > a > b\nError: x\n` });
    const { code, data } = await json(p);
    expect(code).toBe(1);
    expect(stepOf(data, 'test').status).toBe('fail');
  });
});

describe('compact text output (BR8, AC9)', () => {
  it('AC9: 12 new errors → 10 lines + `… 2 more`', async () => {
    const tc = Array.from({ length: 12 }, (_, i) => `src/f${String(i)}.ts(1,1): error TS2304: Cannot find name 'n${String(i)}'.`).join('\n') + '\n';
    const p = await project({ tc });
    const out = lines((await run(p)).stdout).map((l) => l.trim());
    expect(out.filter((l) => /^src\/f\d+\.ts\(1\): TS2304 — /.test(l))).toHaveLength(10);
    expect(out).toContain('… 2 more');
  });

  it('AC9: a long message is cut to 160 chars', async () => {
    const p = await project({ tc: `src/a.ts(1,1): error TS2322: ${'y'.repeat(300)}\n` });
    const out = lines((await run(p)).stdout).map((l) => l.trim());
    const line = out.find((l) => l.startsWith('src/a.ts(1): TS2322'));
    expect(line).toBeDefined();
    expect(line!.length).toBeLessThanOrEqual(160);
  });

  it('BR8: parsed failures replace the raw tail in text output', async () => {
    const p = await project({ tc: `noise-line\n${TS_A}` });
    const out = lines((await run(p)).stdout).map((l) => l.trim());
    expect(out).toContain("src/a.ts(3): TS2322 — Type 'string' is not assignable to type 'number'.");
    expect(out).not.toContain('noise-line');
  });
});

describe('--json fields (BR9, AC10)', () => {
  it('AC10: every step has failures, preExisting, parsed; report has baseline and warning; old fields stay', async () => {
    const p = await project({ tc: TS_A });
    const { data } = await json(p);
    expect(Object.keys(data)).toEqual(expect.arrayContaining(['steps', 'ok', 'interrupted', 'baseline', 'warning']));
    expect(data.baseline).toBe(false);
    expect(data.warning).toBeNull();
    for (const s of data.steps) {
      expect(Object.keys(s)).toEqual(expect.arrayContaining(['name', 'command', 'status', 'exitCode', 'tail', 'failures', 'preExisting', 'parsed']));
      expect(Array.isArray(s.failures)).toBe(true);
      expect(typeof s.preExisting).toBe('number');
      expect(typeof s.parsed).toBe('boolean');
    }
    expect(stepOf(data, 'typecheck')).toMatchObject({ status: 'fail', exitCode: 2, preExisting: 0, parsed: true });
    expect(stepOf(data, 'typecheck').failures).toEqual([{ file: 'src/a.ts', line: 3, code: 'TS2322', message: "Type 'string' is not assignable to type 'number'." }]);
    expect(stepOf(data, 'typecheck').tail.length).toBeGreaterThan(0);
  });
});

describe('no baseline / bad baseline (BR2, AC11)', () => {
  it('AC11: no baseline file → every failure counts; exit 1; baseline false', async () => {
    const p = await project({ tc: TS_A });
    const { code, data } = await json(p);
    expect(code).toBe(1);
    expect(data.baseline).toBe(false);
    expect(stepOf(data, 'typecheck')).toMatchObject({ status: 'fail', preExisting: 0 });
  });

  it('AC11: runVerify with useBaseline false ignores an existing baseline', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    const r = await runVerify({ name: maestrokit.name, cwd: p.dir, signal: signal(), useBaseline: false });
    expect(r.baseline).toBe(false);
    expect(r.steps.find((s) => s.name === 'typecheck')?.status).toBe('fail');
  });

  it.each([
    ['invalid JSON', '{ not json'],
    ['wrong shape', '{"version": 7, "steps": []}'],
  ])('%s baseline → warning on stderr, compared as if none', async (_case, text) => {
    const p = await project({ tc: TS_A });
    await mkdir(path.dirname(baselinePath(p)), { recursive: true });
    await writeFile(baselinePath(p), text);
    const r = await run(p);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Baseline unreadable — ignored. Run maestrokit verify --save-baseline.');
  });

  it('readBaseline on a missing file → baseline null, warning null', async () => {
    const p = await project();
    expect(await readBaseline(p.dir, maestrokit.name)).toEqual({ baseline: null, warning: null });
  });
});

// MVP cleanup BR7 / AC7: the printed line, indent included, is at most 160 chars.
describe('verify text output — 160 chars incl. indent (mvp-cleanup BR7, AC7)', () => {
  it('AC7: a 400-char message → the printed failure line (with its indent) is ≤ 160', async () => {
    const p = await project({ tc: `src/a.ts(1,1): error TS2322: ${'y'.repeat(400)}\n` });
    const raw = (await run(p)).stdout.replace(/\r\n/g, '\n').split('\n');
    const line = raw.find((l) => l.includes('src/a.ts(1): TS2322'));
    expect(line).toBeDefined();
    expect(line!.startsWith('  ')).toBe(true);
    expect(line!.length).toBeLessThanOrEqual(160);
  });

  it('BR7: every printed failure line of a long-path test failure is ≤ 160', async () => {
    const file = `src/${'deep/'.repeat(30)}x.test.ts`;
    const p = await project({ test: ` FAIL  ${file} > ${'suite '.repeat(30)}> ${'case '.repeat(30)}\n` });
    const raw = (await run(p)).stdout.replace(/\r\n/g, '\n').split('\n').filter((l) => l.startsWith('  src/'));
    expect(raw.length).toBe(1);
    for (const l of raw) expect(l.length).toBeLessThanOrEqual(160);
  });
});

// MVP cleanup BR8 / AC8: the baseline stores each failed step's exit code.
describe('baseline exit codes (mvp-cleanup BR8, AC8)', () => {
  const CRASH = 'RangeError: Maximum call stack size exceeded\n    at checkSourceFile (tsc.js:1:1)\n';
  /** typecheck now exits with `code` whenever it prints something */
  const typecheckExit = (p: VerifyProject, code: number) =>
    editManifest(p.dir, (m) => {
      (m.scripts as Record<string, string>).typecheck = `node emit.js tc.txt ${String(code)}`;
    });
  const readSaved = async (p: VerifyProject) =>
    JSON.parse(await readFile(baselinePath(p), 'utf8')) as { steps: Record<string, { failed: boolean; exitCode?: number | null }> };

  it('BR8: --save-baseline stores the exit code of a failed step', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    expect((await readSaved(p)).steps.typecheck).toMatchObject({ failed: true, exitCode: 2 });
  });

  it('BR8: a baseline file with exitCode is read without a warning', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    const r = await readBaseline(p.dir, maestrokit.name);
    expect(r.warning).toBeNull();
    expect(r.baseline?.steps.typecheck?.exitCode).toBe(2);
  });

  it('AC8: baseline tsc exit 2 with error A; now error A + crash text with exit 1 → fail, exit 1', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_A + CRASH });
    await typecheckExit(p, 1);
    const { code, data } = await json(p);
    expect(code).toBe(1);
    expect(stepOf(data, 'typecheck')).toMatchObject({ status: 'fail', exitCode: 1 });
  });

  it('AC8: the same, in text output → `✖ typecheck (exit 1)`', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_A + CRASH });
    await typecheckExit(p, 1);
    const r = await run(p);
    expect(r.code).toBe(1);
    expect(lines(r.stdout).some((l) => l.startsWith('✖ typecheck (exit 1)'))).toBe(true);
  });

  it('AC8: same exit code (2) with error A + extra unparsed text → pass, pre-existing (documented limit)', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_A + CRASH });
    const { code, data } = await json(p);
    expect(code).toBe(0);
    expect(stepOf(data, 'typecheck')).toMatchObject({ status: 'pass', preExisting: 1 });
  });

  it('AC8: a baseline file without exitCode keeps today\'s rule — error A with another exit code → pass', async () => {
    const p = await project({ tc: TS_A });
    await mkdir(path.dirname(baselinePath(p)), { recursive: true });
    await writeFile(baselinePath(p), `${JSON.stringify({ version: 1, steps: { typecheck: { failed: true, parsed: true, keys: [TS_A_KEY] } } }, null, 2)}\n`);
    await emit(p, { tc: TS_A + CRASH });
    await typecheckExit(p, 1);
    const { code, data } = await json(p);
    expect(code).toBe(0);
    expect(data.warning).toBeNull();
    expect(stepOf(data, 'typecheck')).toMatchObject({ status: 'pass', preExisting: 1 });
  });

  it('BR8: exitCode null in the baseline also keeps today\'s rule', async () => {
    const p = await project({ tc: TS_A });
    await mkdir(path.dirname(baselinePath(p)), { recursive: true });
    await writeFile(baselinePath(p), `${JSON.stringify({ version: 1, steps: { typecheck: { failed: true, parsed: true, keys: [TS_A_KEY], exitCode: null } } })}\n`);
    await typecheckExit(p, 1);
    const { code, data } = await json(p);
    expect(code).toBe(0);
    expect(data.warning).toBeNull();
  });

  it('BR8: a new parsed error still fails whatever the exit code', async () => {
    const p = await project({ tc: TS_A });
    await save(p);
    await emit(p, { tc: TS_A + TS_B });
    const { code, data } = await json(p);
    expect(code).toBe(1);
    expect(stepOf(data, 'typecheck').failures.map((f) => f.file)).toEqual(['src/b.ts']);
  });
});
