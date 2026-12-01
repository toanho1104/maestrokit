import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOutput, type Failure } from '../../src/core/verify-parse.js';
import { REPO_ROOT } from '../helpers/temp.js';

// spec 2026-12-01-flutter-verify — parsers for `flutter analyze` (BR3) and `flutter test` (BR4, BR5).
// Recorded output in fixtures/verify-output/flutter-*.txt; `<CWD>/x/y` → absolute native path under CWD.
const CWD = path.resolve(path.sep, 'home', 'dev', 'my_app');
async function recorded(name: string): Promise<string> {
  const text = await readFile(path.join(REPO_ROOT, 'fixtures', 'verify-output', name), 'utf8');
  return text.replace(/<CWD>\/(\S+)/g, (_m, rel: string) => path.join(CWD, ...rel.split('/')));
}
const crlf = (text: string): string => text.replace(/\r?\n/g, '\r\n');
const pick = (fs: readonly Failure[]): [string, number | null, string, string][] => fs.map((f) => [f.file, f.line, f.code, f.message]);

const ANALYZE_EXPECTED: [string, number | null, string, string][] = [
  ['lib/src/counter.dart', 8, 'argument_type_not_assignable', "The argument type 'String' can't be assigned to the parameter type 'int'."],
  ['lib/src/home_page.dart', 30, 'unused_local_variable', "The value of the local variable 'unused' isn't used"],
  ['lib/main.dart', 12, 'prefer_const_constructors', "Use 'const' with the constructor to improve performance"],
];

describe('parseOutput — flutter analyze (BR3, AC3)', () => {
  it('AC3: bullet form with an error, a warning and an info → 3 failures with file, line, rule, message', async () => {
    const r = parseOutput(await recorded('flutter-analyze.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual(ANALYZE_EXPECTED);
  });

  it('AC3: ` - ` form (terminals without Unicode) parses the same', async () => {
    const r = parseOutput(await recorded('flutter-analyze-ascii.txt'), CWD);
    expect(pick(r.failures)).toEqual(ANALYZE_EXPECTED);
  });

  it('AC3: CRLF line endings parse the same', async () => {
    const r = parseOutput(crlf(await recorded('flutter-analyze.txt')), CWD);
    expect(pick(r.failures)).toEqual(ANALYZE_EXPECTED);
  });

  it('AC3: Windows `lib\\x.dart` paths become `lib/x.dart`', async () => {
    const r = parseOutput(await recorded('flutter-analyze-windows.txt'), CWD);
    expect(pick(r.failures)).toEqual([
      ['lib/src/counter.dart', 8, 'argument_type_not_assignable', "The argument type 'String' can't be assigned to the parameter type 'int'."],
      ['lib/main.dart', 12, 'prefer_const_constructors', "Use 'const' with the constructor to improve performance"],
    ]);
  });

  it('AC3: "No issues found!" → no failures', async () => {
    const r = parseOutput(await recorded('flutter-analyze-clean.txt'), CWD);
    expect(r.failures).toEqual([]);
    expect(r.noTests).toBe(false);
  });
});

describe('parseOutput — flutter test (BR4, AC4)', () => {
  it('AC4: 2 failing tests (one absolute path) and a load failure → 3 failures, relative files, names as messages', async () => {
    const r = parseOutput(await recorded('flutter-test.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual([
      ['test/widget_test.dart', null, 'test', 'Counter increments smoke test'],
      ['test/models/cart_test.dart', null, 'test', 'Cart totals sums item prices'],
      ['test/broken_test.dart', null, 'test', 'test file failed to run'],
    ]);
  });

  it('AC4: CRLF line endings parse the same', async () => {
    const r = parseOutput(crlf(await recorded('flutter-test.txt')), CWD);
    expect(r.failures).toHaveLength(3);
    expect(r.failures.map((f) => f.file)).toEqual(['test/widget_test.dart', 'test/models/cart_test.dart', 'test/broken_test.dart']);
  });

  it('AC4: the same failure printed twice with [E] counts twice (multiset)', async () => {
    const r = parseOutput(await recorded('flutter-test-repeat.txt'), CWD);
    expect(pick(r.failures)).toEqual([
      ['test/models/cart_test.dart', null, 'test', 'Cart totals sums item prices'],
      ['test/models/cart_test.dart', null, 'test', 'Cart totals sums item prices'],
    ]);
  });
});

describe('parseOutput — flutter no tests (BR5, AC5)', () => {
  it.each([
    ['flutter-test-no-dir.txt', 'Test directory "test" not found.'],
    ['flutter-test-no-tests-bare.txt', 'No tests ran.'],
    ['flutter-test-no-tests.txt', '00:00 +0: No tests ran.'],
  ])('AC5: %s (%s) → noTests, no failures', async (name) => {
    const r = parseOutput(await recorded(name), CWD);
    expect(r.noTests).toBe(true);
    expect(r.failures).toEqual([]);
  });
});

// Amendment after the real SDK check (Flutter 3.50.1): fixtures/verify-output/flutter-real-*.txt, kept as recorded.
describe('parseOutput — real flutter test output (BR4b, AC9)', () => {
  it('AC9: single test file (no file on the [E] line) → 1 failure from the `Failing tests:` block', async () => {
    const r = parseOutput(await recorded('flutter-real-test-single.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual([['test/widget_test.dart', null, 'test', 'Counter increments smoke test']]);
  });

  it('AC9: several test files → 3 failures (load, `Cart sums`, counter test), no duplicates', async () => {
    const r = parseOutput(await recorded('flutter-real-test-multi.txt'), CWD);
    expect(pick(r.failures)).toEqual([
      ['test/broken_test.dart', null, 'test', 'test file failed to run'],
      ['test/m/cart_test.dart', null, 'test', 'Cart sums'],
      ['test/widget_test.dart', null, 'test', 'Counter increments smoke test'],
    ]);
  });

  it('AC9: CRLF line endings parse the same', async () => {
    const r = parseOutput(crlf(await recorded('flutter-real-test-single.txt')), CWD);
    expect(pick(r.failures)).toEqual([['test/widget_test.dart', null, 'test', 'Counter increments smoke test']]);
  });

  it('BR4b: when the `Failing tests:` block exists, progress [E] lines are ignored (one [E] printed twice, listed once → 1)', () => {
    const output = [
      '00:01 +0 -1: test/a_test.dart: adds [E]',
      '  Expected: <2>',
      '00:01 +0 -2: test/a_test.dart: adds [E]',
      '  Pending timers after tearDown.',
      '00:01 +0 -2: Some tests failed.',
      '',
      'Failing tests:',
      '  test/a_test.dart: adds',
      '',
    ].join('\n');
    expect(pick(parseOutput(output, CWD).failures)).toEqual([['test/a_test.dart', null, 'test', 'adds']]);
  });
});

describe('parseOutput — real flutter no-tests output (BR5b, AC10)', () => {
  it('AC10: `Test directory "test" does not appear to contain any test files.` → noTests, no failures', async () => {
    const r = parseOutput(await recorded('flutter-real-test-empty-dir.txt'), CWD);
    expect(r.noTests).toBe(true);
    expect(r.failures).toEqual([]);
  });
});

describe('parseOutput — real flutter analyze output (BR3 guard)', () => {
  it('BR3: real analyze output → one failure per issue line (6), file, line, rule, message', async () => {
    const r = parseOutput(await recorded('flutter-real-analyze.txt'), CWD);
    expect(pick(r.failures)).toEqual([
      ['lib/bad.dart', 1, 'unused_import', "Unused import: 'dart:io'. Try removing the import directive"],
      ['lib/bad.dart', 2, 'invalid_assignment', "A value of type 'String' can't be assigned to a variable of type 'int'. Try changing the type of the variable, or casting the right-hand type to 'int'"],
      ['lib/bad.dart', 4, 'unnecessary_new', "Unnecessary 'new' keyword. Try removing the 'new' keyword"],
      ['test/broken_test.dart', 1, 'unused_local_variable', "The value of the local variable 'x' isn't used. Try removing the variable or using it"],
      ['test/broken_test.dart', 1, 'expected_token', "Expected to find ';'"],
      ['test/broken_test.dart', 1, 'missing_identifier', 'Expected an identifier'],
    ]);
  });
});

// Step 5 round 2, F3: only `<path>.dart: loading <same path>.dart` is a load failure (BR4b), not a test whose name starts with "loading".
describe('parseOutput — Failing tests block, test named "loading …" (BR4b, F3)', () => {
  it('F3: `  test/a_test.dart: loading spinner shows` is a failed test, message = its name', () => {
    const output = ['00:01 +0 -1: Some tests failed.', '', 'Failing tests:', '  test/a_test.dart: loading spinner shows', ''].join('\n');
    expect(pick(parseOutput(output, CWD).failures)).toEqual([['test/a_test.dart', null, 'test', 'loading spinner shows']]);
  });

  it('F3: `  <abs>/test/b_test.dart: loading <abs>/test/b_test.dart` is still a load failure', () => {
    const abs = path.join(CWD, 'test', 'b_test.dart');
    const output = ['Failing tests:', `  ${abs}: loading ${abs}`, ''].join('\n');
    expect(pick(parseOutput(output, CWD).failures)).toEqual([['test/b_test.dart', null, 'test', 'test file failed to run']]);
  });
});
