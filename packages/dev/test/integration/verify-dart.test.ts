import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { setupDartPackage, type DartPackage } from '../helpers/dart-package.js';
import { recorded } from '../helpers/flutter-project.js';
import { createTestIo } from '../helpers/io.js';
import { removeDir } from '../helpers/temp.js';
import { pathWith } from '../helpers/verify-project.js';
import { testPackageInfo } from '../helpers/project.js';

// Dart package / Flutter plugin support AC7 (BR3, BR5, BR6). A pure Dart package installed by init: no package.json,
// `.maestrokit/config.yml` with the Dart commands (changed for git-required init BR6: no stack.yaml step any more), and a fake `dart` first on PATH that prints real Dart 3.14 output.
const cleanup: string[] = [];
let savedPath: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function dartPackage(): Promise<DartPackage> {
  const p = await setupDartPackage();
  cleanup.push(p.root);
  process.env.PATH = pathWith(p.binDir);
  return p;
}
const signal = (): AbortSignal => new AbortController().signal;
async function run(cwd: string, flags: { json?: boolean } = {}) {
  const t = createTestIo(cwd);
  const code = await verifyCommand({ pkg: await testPackageInfo(), cwd, io: t.io, signal: signal(), json: flags.json === true, saveBaseline: false });
  return { code, stdout: t.stdout(), stderr: t.stderr() };
}
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');

interface JsonStep { name: string; status: string; command: string | null; exitCode: number | null; note?: string; failures: { file: string; line: number | null; code: string; message: string }[] }
interface JsonReport { steps: JsonStep[]; ok: boolean }
const json = (stdout: string): JsonReport => JSON.parse(stdout) as JsonReport;

describe('verify in a Dart package — commands (AC7)', () => {
  it('AC7: no package.json + config.yml Dart commands → `dart analyze` then `dart test`, typecheck not run', async () => {
    const p = await dartPackage();
    const r = await run(p.dir, { json: true });
    expect(r.code, r.stderr).toBe(0);
    const report = json(r.stdout);
    expect(report.steps.map((s) => [s.name, s.command])).toEqual([
      ['typecheck', null],
      ['lint', 'dart analyze'],
      ['test', 'dart test'],
    ]);
    expect(report.steps.find((s) => s.name === 'lint')?.status).toBe('pass');
    expect(report.steps.find((s) => s.name === 'test')?.status).toBe('pass');
    expect(await p.calls()).toEqual(['analyze', 'test']);
  });

  it('AC7: typecheck step is skipped with note `covered by lint`; text line `– typecheck covered by lint`', async () => {
    const p = await dartPackage();
    const r = await run(p.dir, { json: true });
    expect(json(r.stdout).steps[0]).toMatchObject({ name: 'typecheck', status: 'skipped', command: null, exitCode: null, note: 'covered by lint' });
    const text = await run(p.dir);
    expect(lines(text.stdout)[0]).toBe('– typecheck covered by lint');
  });
});

describe('verify in a Dart package — failures (AC7, BR5, BR6)', () => {
  it('AC7: real `dart analyze` output → lint fails with 3 failures; exit 1', async () => {
    const p = await dartPackage();
    await p.output('analyze', await recorded('dart-real-analyze.txt', p.dir), 3);
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(1);
    const lint = json(r.stdout).steps.find((s) => s.name === 'lint');
    expect(lint?.status).toBe('fail');
    expect(lint?.failures.map((f) => [f.file, f.line, f.code])).toEqual([
      ['lib/bad.dart', 2, 'invalid_assignment'],
      ['lib/bad.dart', 1, 'unused_import'],
      ['lib/bad.dart', 3, 'unnecessary_new'],
    ]);
  });

  it('AC7: real `dart test` output (several files) → test fails with 3 failures; exit 1', async () => {
    const p = await dartPackage();
    await p.output('test', await recorded('dart-real-test-multi.txt', p.dir), 1);
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(1);
    const t = json(r.stdout).steps.find((s) => s.name === 'test');
    expect(t?.status).toBe('fail');
    expect(t?.failures.map((f) => [f.file, f.message])).toEqual([
      ['test/broken_test.dart', 'test file failed to run'],
      ['test/m/calc_test.dart', 'Calc adds'],
      ['test/m/calc_test.dart', 'Calc loading spinner'],
    ]);
  });

  it.each([
    ['dart-real-test-empty-dir.txt', 79],
    ['dart-real-test-no-dir.txt', 64],
  ])('AC7: %s (exit %i) → test no-tests, verify exit 0', async (fixture, code) => {
    const p = await dartPackage();
    await p.output('test', await recorded(fixture, p.dir), code);
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(0);
    expect(json(r.stdout).steps.find((s) => s.name === 'test')?.status).toBe('no-tests');
  });
});
