import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOutput, type Failure } from '@maestrokit/core/verify-parse.js';
import { REPO_ROOT } from '../helpers/temp.js';

// Dart package / Flutter plugin support — `dart analyze` (BR5) and `dart test` (BR6) parsers.
// Real Dart 3.14 output in fixtures/verify-output/dart-real-*.txt, kept as recorded.
const CWD = path.resolve(path.sep, 'home', 'dev', 'dpkg');
async function recorded(name: string): Promise<string> {
  const text = await readFile(path.join(REPO_ROOT, 'fixtures', 'verify-output', name), 'utf8');
  return text.replace(/<CWD>\/(\S+)/g, (_m, rel: string) => path.join(CWD, ...rel.split('/')));
}
const crlf = (text: string): string => text.replace(/\r?\n/g, '\r\n');
const pick = (fs: readonly Failure[]): [string, number | null, string, string][] => fs.map((f) => [f.file, f.line, f.code, f.message]);

/** The three issue lines of dart-real-analyze.txt, message as printed (between the location and the rule). */
const ANALYZE_EXPECTED: [string, number | null, string, string][] = [
  ['lib/bad.dart', 2, 'invalid_assignment', "A value of type 'String' can't be assigned to a variable of type 'int'. Try changing the type of the variable, or casting the right-hand type to 'int'."],
  ['lib/bad.dart', 1, 'unused_import', "Unused import: 'dart:io'. Try removing the import directive."],
  ['lib/bad.dart', 3, 'unnecessary_new', "Unnecessary 'new' keyword. Try removing the 'new' keyword."],
];

describe('parseOutput — real dart analyze output (BR5, AC5)', () => {
  it('AC5: error, warning and info lines → 3 failures with file, line, rule, message', async () => {
    const r = parseOutput(await recorded('dart-real-analyze.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual(ANALYZE_EXPECTED);
  });

  it('AC5: CRLF line endings parse the same', async () => {
    const r = parseOutput(crlf(await recorded('dart-real-analyze.txt')), CWD);
    expect(pick(r.failures)).toEqual(ANALYZE_EXPECTED);
  });

  it('AC5: Windows `lib\\x.dart` paths become `lib/x.dart`', async () => {
    const text = (await recorded('dart-real-analyze.txt')).replace(/lib\/bad\.dart/g, 'lib\\src\\bad.dart');
    const r = parseOutput(text, CWD);
    expect(r.failures.map((f) => f.file)).toEqual(['lib/src/bad.dart', 'lib/src/bad.dart', 'lib/src/bad.dart']);
  });

  it('AC5: an absolute path becomes project-relative', () => {
    const abs = path.join(CWD, 'lib', 'a.dart');
    const r = parseOutput(`  error - ${abs}:4:2 - Undefined name 'x'. - undefined_identifier\n`, CWD);
    expect(pick(r.failures)).toEqual([['lib/a.dart', 4, 'undefined_identifier', "Undefined name 'x'."]]);
  });

  it('AC5: "No issues found!" → no failures', async () => {
    const r = parseOutput(await recorded('dart-real-analyze-clean.txt'), CWD);
    expect(r.failures).toEqual([]);
    expect(r.noTests).toBe(false);
  });
});

describe('parseOutput — real dart test output (BR6, AC6)', () => {
  it('AC6: single test file (no file on the [E] lines) → 2 failures from the `Failing tests:` block', async () => {
    const r = parseOutput(await recorded('dart-real-test-single.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual([
      ['test/m/calc_test.dart', null, 'test', 'Calc adds'],
      ['test/m/calc_test.dart', null, 'test', 'Calc loading spinner'],
    ]);
  });

  it('AC6: several test files → 3 failures (load + 2), no duplicates', async () => {
    const r = parseOutput(await recorded('dart-real-test-multi.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual([
      ['test/broken_test.dart', null, 'test', 'test file failed to run'],
      ['test/m/calc_test.dart', null, 'test', 'Calc adds'],
      ['test/m/calc_test.dart', null, 'test', 'Calc loading spinner'],
    ]);
  });

  it('AC6: CRLF line endings parse the same', async () => {
    const r = parseOutput(crlf(await recorded('dart-real-test-multi.txt')), CWD);
    expect(r.failures).toHaveLength(3);
  });

  it('AC6: all tests passed → no failures, not no-tests', async () => {
    const r = parseOutput(await recorded('dart-real-test-pass.txt'), CWD);
    expect(r.failures).toEqual([]);
    expect(r.noTests).toBe(false);
  });
});

describe('parseOutput — real dart no-tests output (BR6, AC6)', () => {
  it.each([
    ['dart-real-test-empty-dir.txt', 'No tests were found.'],
    ['dart-real-test-no-dir.txt', 'No test files were passed and the default "test/" directory doesn\'t exist.'],
  ])('AC6: %s (%s) → noTests, no failures', async (name) => {
    const r = parseOutput(await recorded(name), CWD);
    expect(r.noTests).toBe(true);
    expect(r.failures).toEqual([]);
  });

  it.each([
    ['No tests were found.'],
    ['No test files were passed and the default "test/" directory doesn\'t exist.'],
  ])('AC6: the line "%s" alone → noTests', (line) => {
    expect(parseOutput(`${line}\n`, CWD).noTests).toBe(true);
  });
});
