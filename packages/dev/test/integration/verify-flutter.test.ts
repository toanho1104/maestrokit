import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { BASELINE_FILE } from '@maestrokit/core/verify-baseline.js';
import { runVerify } from '@maestrokit/core/verify.js';
import { recorded, setupFlutterProject, type FlutterProject } from '../helpers/flutter-project.js';
import { createTestIo } from '../helpers/io.js';
import { FLUTTER_PROFILE_PATH, INVALID_YAML_PUBSPEC } from '../helpers/pubspec.js';
import { exists, removeDir } from '../helpers/temp.js';
import { PASSING_SCRIPTS, pathWith, setupVerifyProject } from '../helpers/verify-project.js';
import { maestrokit } from '../../src/edition.js';
import { testPackageInfo } from '../helpers/project.js';

// Flutter verify. A Flutter app: no package.json, `.maestrokit/config.yml` with the Flutter commands (changed for git-required init
// BR6: no stack.yaml step any more), and a fake `flutter` first on PATH that prints recorded output (no Flutter SDK in CI; a manual run checks the real one).
const cleanup: string[] = [];
let savedPath: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function flutterApp(options: { pubspec?: string } = {}): Promise<FlutterProject> {
  const p = await setupFlutterProject(options);
  cleanup.push(p.root);
  process.env.PATH = pathWith(p.binDir);
  return p;
}
const signal = (): AbortSignal => new AbortController().signal;
async function run(cwd: string, flags: { json?: boolean; saveBaseline?: boolean } = {}) {
  const t = createTestIo(cwd);
  const code = await verifyCommand({ pkg: await testPackageInfo(), cwd, io: t.io, signal: signal(), json: flags.json === true, saveBaseline: flags.saveBaseline === true });
  return { code, stdout: t.stdout(), stderr: t.stderr() };
}
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');

interface JsonStep { name: string; status: string; command: string | null; exitCode: number | null; note?: string; failures: { file: string; line: number | null; code: string; message: string }[]; preExisting: number }
interface JsonReport { steps: JsonStep[]; ok: boolean }
const json = (stdout: string): JsonReport => JSON.parse(stdout) as JsonReport;

/** One extra analyzer issue appended to the recorded bullet output. */
const EXTRA_ISSUE = "warning • Unused import: 'dart:async' • lib/src/api.dart:1:8 • unused_import";
function withExtraIssue(analyze: string): string {
  return analyze.replace('\n\n3 issues found.', `\n${EXTRA_ISSUE}\n\n4 issues found.`);
}

describe('verify in a Flutter app — commands (BR1, AC1)', () => {
  it('AC1: no package.json + config.yml Flutter commands → `flutter analyze` then `flutter test`, shown in --json command', async () => {
    const p = await flutterApp();
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(0);
    const report = json(r.stdout);
    expect(report.steps.map((s) => [s.name, s.command])).toEqual([
      ['typecheck', null],
      ['lint', 'flutter analyze'],
      ['test', 'flutter test'],
    ]);
    expect(report.steps.find((s) => s.name === 'lint')?.status).toBe('pass');
    expect(report.steps.find((s) => s.name === 'test')?.status).toBe('pass');
    expect(await p.calls()).toEqual(['analyze', 'test']);
  });
});

describe('verify in a Flutter app — typecheck covered by lint (BR2, AC2)', () => {
  it('AC2: text output first line is `– typecheck covered by lint`', async () => {
    const p = await flutterApp();
    const r = await run(p.dir);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)[0]).toBe('– typecheck covered by lint');
    expect(r.stdout).not.toContain('typecheck skipped');
  });

  it('AC2: JSON typecheck step: status skipped, note `covered by lint`, not run', async () => {
    const p = await flutterApp();
    const r = await run(p.dir, { json: true });
    expect(json(r.stdout).steps[0]).toMatchObject({ name: 'typecheck', status: 'skipped', command: null, exitCode: null, note: 'covered by lint' });
    expect((await p.calls()).filter((c) => !/^(analyze|test)\b/.test(c))).toEqual([]);
  });

  // Changed in stack-free core (requirements §User-visible behavior): a step with no command anywhere gets the "no command" note.
  it('AC2: RN project (stack.yaml without the key, no typecheck script) → `– typecheck: no command — …`, not covered by lint', async () => {
    const v = await setupVerifyProject({ scripts: { lint: PASSING_SCRIPTS.lint!, test: PASSING_SCRIPTS.test! }, stackCommands: { lint: 'node step.js lint-fb {files}' } });
    cleanup.push(v.root);
    process.env.PATH = pathWith(v.binDir);
    const text = await run(v.dir);
    expect(lines(text.stdout)[0]).toBe('– typecheck: no command — set commands.typecheck in .maestrokit/config.yml');
    const r = await runVerify({ name: maestrokit.name, cwd: v.dir, signal: signal() });
    expect(r.steps[0]).toMatchObject({ name: 'typecheck', status: 'skipped', note: 'no command — set commands.typecheck in .maestrokit/config.yml' });
  });
});

describe('verify in a Flutter app — failures (BR3, BR4, AC3, AC4)', () => {
  it('AC3: recorded analyze output → lint fails with 3 failures; text lists them; exit 1', async () => {
    const p = await flutterApp();
    await p.output('analyze', await recorded('flutter-analyze.txt', p.dir), 1);
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(1);
    const lint = json(r.stdout).steps.find((s) => s.name === 'lint');
    expect(lint?.status).toBe('fail');
    expect(lint?.failures.map((f) => [f.file, f.line, f.code])).toEqual([
      ['lib/src/counter.dart', 8, 'argument_type_not_assignable'],
      ['lib/src/home_page.dart', 30, 'unused_local_variable'],
      ['lib/main.dart', 12, 'prefer_const_constructors'],
    ]);
    const text = await run(p.dir);
    expect(text.stdout).toContain('lib/main.dart(12): prefer_const_constructors — Use \'const\' with the constructor to improve performance');
  });

  it('AC4: recorded test output (absolute path, load failure) → test fails with 3 failures, relative files', async () => {
    const p = await flutterApp();
    await p.output('test', await recorded('flutter-test.txt', p.dir), 1);
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(1);
    const t = json(r.stdout).steps.find((s) => s.name === 'test');
    expect(t?.status).toBe('fail');
    expect(t?.failures.map((f) => [f.file, f.code, f.message])).toEqual([
      ['test/widget_test.dart', 'test', 'Counter increments smoke test'],
      ['test/models/cart_test.dart', 'test', 'Cart totals sums item prices'],
      ['test/broken_test.dart', 'test', 'test file failed to run'],
    ]);
  });
});

describe('verify in a Flutter app — no tests (BR5, AC5)', () => {
  it.each([
    ['flutter-test-no-dir.txt', 1],
    ['flutter-test-no-tests.txt', 79],
  ])('AC5: %s (exit %i) → test no-tests, `– test no tests`, verify exit 0', async (fixture, code) => {
    const p = await flutterApp();
    await p.output('test', await recorded(fixture, p.dir), code);
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(0);
    expect(json(r.stdout).steps.find((s) => s.name === 'test')?.status).toBe('no-tests');
    const text = await run(p.dir);
    expect(text.code).toBe(0);
    expect(lines(text.stdout)).toContain('– test no tests');
  });
});

describe('verify in a Flutter app — baseline (BR6, AC6)', () => {
  it('AC6: save with analyze failures → same failures pass with `3 pre-existing (ignored)`; one extra → fail listing only it', async () => {
    const p = await flutterApp();
    const analyze = await recorded('flutter-analyze.txt', p.dir);
    await p.output('analyze', analyze, 1);

    const saved = await run(p.dir, { saveBaseline: true });
    expect(saved.code).toBe(0);
    expect(await exists(path.join(p.dir, ...BASELINE_FILE.split('/')))).toBe(true);
    expect(saved.stdout).toContain('Baseline saved: 3 failures');

    const same = await run(p.dir);
    expect(same.code).toBe(0);
    expect(lines(same.stdout)).toContain('✔ lint: 3 pre-existing (ignored)');

    await p.output('analyze', withExtraIssue(analyze), 1);
    const more = await run(p.dir, { json: true });
    expect(more.code).toBe(1);
    const lint = json(more.stdout).steps.find((s) => s.name === 'lint');
    expect(lint).toMatchObject({ status: 'fail', preExisting: 3 });
    expect(lint?.failures.map((f) => [f.file, f.line, f.code, f.message])).toEqual([['lib/src/api.dart', 1, 'unused_import', "Unused import: 'dart:async'"]]);
    const text = await run(p.dir);
    expect(text.stdout).toContain("lib/src/api.dart(1): unused_import — Unused import: 'dart:async'");
    expect(text.stdout).not.toContain('prefer_const_constructors');
  });
});

describe('verify in a Flutter app — pubspec is never read (BR7, AC7)', () => {
  it('AC7: invalid pubspec.yaml next to the Flutter config.yml → verify still runs both commands', async () => {
    const p = await flutterApp({ pubspec: INVALID_YAML_PUBSPEC });
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(0);
    expect(r.stderr).not.toMatch(/pubspec/i);
    expect(json(r.stdout).steps.map((s) => [s.name, s.status])).toEqual([
      ['typecheck', 'skipped'],
      ['lint', 'pass'],
      ['test', 'pass'],
    ]);
    expect(await p.calls()).toEqual(['analyze', 'test']);
  });

  it('AC7: --save-baseline with an invalid pubspec.yaml still writes the baseline', async () => {
    const p = await flutterApp({ pubspec: INVALID_YAML_PUBSPEC });
    await p.output('analyze', await recorded('flutter-analyze.txt', p.dir), 1);
    const r = await run(p.dir, { saveBaseline: true });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Baseline saved: 3 failures');
  });
});

// Changed for git-required init (BR6, AC7): a leftover Flutter stack.yaml (with `typecheck_covered_by`) is not read; only
// config.yml says "covered by lint".
describe('verify in a Flutter app — a leftover stack.yaml is ignored', () => {
  it('AC7: no config.yml commands, a leftover Flutter stack.yaml → `– typecheck: no command — …`, flutter never run', async () => {
    const p = await flutterApp();
    await writeFile(path.join(p.dir, '.maestrokit', 'config.yml'), 'keepSpecs: 0\nlanguage: auto\n');
    await writeFile(path.join(p.dir, '.maestrokit', 'stack.yaml'), stringify(parse(await readFile(FLUTTER_PROFILE_PATH, 'utf8'))));
    const r = await run(p.dir);
    expect(lines(r.stdout)[0]).toBe('– typecheck: no command — set commands.typecheck in .maestrokit/config.yml');
    expect(await p.calls()).toEqual([]);
  });
});

// Amendment after the real SDK check (Flutter 3.50.1): real recordings through the fake `flutter`.
describe('verify in a Flutter app — real flutter test output (BR4b, BR5b, AC9, AC10)', () => {
  it('AC9: real single-file output → test fails with 1 failure test/widget_test.dart, exit 1', async () => {
    const p = await flutterApp();
    await p.output('test', await recorded('flutter-real-test-single.txt', p.dir), 1);
    const r = await run(p.dir, { json: true });
    expect(r.code).toBe(1);
    const t = json(r.stdout).steps.find((s) => s.name === 'test');
    expect(t?.status).toBe('fail');
    expect(t?.failures.map((f) => [f.file, f.code, f.message])).toEqual([['test/widget_test.dart', 'test', 'Counter increments smoke test']]);
  });

  it('AC9: real multi-file output → 3 failures, no duplicates; saved baseline then hides all 3', async () => {
    const p = await flutterApp();
    await p.output('test', await recorded('flutter-real-test-multi.txt', p.dir), 1);
    const r = await run(p.dir, { json: true });
    expect(json(r.stdout).steps.find((s) => s.name === 'test')?.failures.map((f) => [f.file, f.message])).toEqual([
      ['test/broken_test.dart', 'test file failed to run'],
      ['test/m/cart_test.dart', 'Cart sums'],
      ['test/widget_test.dart', 'Counter increments smoke test'],
    ]);
    expect((await run(p.dir, { saveBaseline: true })).stdout).toContain('Baseline saved: 3 failures');
    const again = await run(p.dir);
    expect(again.code).toBe(0);
    expect(lines(again.stdout)).toContain('✔ test: 3 pre-existing (ignored)');
  });

  it('AC10: real empty test dir output (exit 1) → test no-tests, `– test no tests`, verify exit 0', async () => {
    const p = await flutterApp();
    await p.output('test', await recorded('flutter-real-test-empty-dir.txt', p.dir), 1);
    const r = await run(p.dir);
    expect(r.code).toBe(0);
    expect(lines(r.stdout)).toContain('– test no tests');
  });
});
