import path from 'node:path';
import type { VerifyStepName } from './verify.js';

/** One error read from a tool's output (spec 2026-11-30-verify-baseline, BR3, BR5). */
export interface Failure {
  /** project-relative POSIX path */
  readonly file: string;
  readonly line: number | null;
  /** `TS2322`, an ESLint rule, or `test` for a failed test */
  readonly code: string;
  /** first line of the message; for tests the test path joined with ` › ` */
  readonly message: string;
}

export interface ParsedOutput {
  readonly failures: Failure[];
  /** Jest "No tests found" / Vitest "No test files found" (BR7) */
  readonly noTests: boolean;
}

const MAX_LINE = 160;
/** ANSI colour codes (ESC [ … letter), stripped before parsing (P4). */
const ANSI = new RegExp(`${String.fromCharCode(0x1b)}\\[[0-9;]*[A-Za-z]`, 'g');
const TSC_PAREN = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/;
const TSC_PRETTY = /^(.+?):(\d+):\d+ - error (TS\d+): (.*)$/;
const ESLINT_ERROR = /^\s+(\d+):\d+\s+error\s+(.+?)\s{2,}(\S+)\s*$/;
const JEST_FAIL = /^\s*FAIL\s+(\S.*?)\s*$/;
const JEST_TEST = /^\s*● (.+?)\s*$/;
const VITEST_SUITE_FAIL = /^\s*FAIL\s+(?:\|[^|]*\|\s+)?(\S+)\s+\[\s*\S+\s*\]\s*$/;
const VITEST_FAIL = /^\s*FAIL\s+(?:\|[^|]*\|\s+)?(\S+?)\s+>\s+(.+?)\s*$/;
const NO_TESTS =
  /^(No tests found, exiting with code|No test files found, exiting with code|Test directory "test" not found\.|Test directory "test" does not appear to contain any test files\.|No tests were found\.|No test files were passed and the default "test\/" directory doesn't exist\.)/;
/** `flutter test` prints `00:00 +0: No tests ran.` (spec flutter-verify BR5). */
const FLUTTER_NO_TESTS = /^(?:\d+:\d+ \+\d+(?: ~\d+)?(?: -\d+)?: )?No tests ran\.$/;
/** `dart analyze`: `  error - lib/a.dart:2:19 - message - rule` — location before the message (spec dart-plugin-basic BR5). */
const DART_ANALYZE = /^\s*(error|warning|info)\s+-\s+(\S+?):(\d+):\d+\s+-\s+(.+?)\s+-\s+([a-z0-9_]+)\s*$/;
/** `  error • message • lib/a.dart:8:22 • rule`; ` - ` on terminals without Unicode (BR3). */
const FLUTTER_ANALYZE = /^\s*(error|warning|info)\s+(?:•|-)\s+(.+?)\s+(?:•|-)\s+(\S+?):(\d+):\d+\s+(?:•|-)\s+([a-z0-9_]+)\s*$/;
/** A line of the `Failing tests:` block at the end of `flutter test` (BR4b). */
const FLUTTER_SUMMARY_LINE = /^\s+(.+?\.dart): (.+?)\s*$/;
/** `00:02 +0 -2: test/a_test.dart: name [E]`; `loading <file> [E]` = load failure (BR4). */
const FLUTTER_TEST_FAIL = /^\d+:\d+ \+\d+(?: ~\d+)? -\d+: (?:loading )?(.+?\.dart)(?:: (.+?))? \[E\]\s*$/;

/** Absolute paths → relative to `cwd`; `\` → `/` (P4). */
function relative(file: string, cwd: string): string {
  const trimmed = file.trim();
  const rel = path.isAbsolute(trimmed) ? path.relative(cwd, trimmed) : trimmed;
  return rel.replace(/\\/g, '/');
}

/** Reads tsc, ESLint stylish, Jest, Vitest, `flutter analyze` and `flutter test` failures from one step's output (BR5); unknown text → none (BR6). */
export function parseOutput(output: string, cwd: string): ParsedOutput {
  const lines = output.replace(ANSI, '').split(/\r?\n/);
  const failures: Failure[] = [];
  let noTests = false;
  let eslintFile: string | null = null;
  let jestFile: string | null = null;
  let jestSummary = false;
  /** flutter test: `[E]` progress lines, replaced by the `Failing tests:` block when there is one (BR4b) */
  const flutterProgress: Failure[] = [];
  let flutterSummary: Failure[] | null = null;
  let inFlutterSummary = false;

  for (const line of lines) {
    if (line.trim() === 'Failing tests:') {
      flutterSummary = [];
      inFlutterSummary = true;
      continue;
    }
    if (inFlutterSummary) {
      const s = FLUTTER_SUMMARY_LINE.exec(line);
      if (s) {
        const name = s[2]!;
        const load = name === `loading ${s[1]!}`; // not a test named "loading …" (step 5 F3)
        flutterSummary?.push({ file: relative(s[1]!, cwd), line: null, code: 'test', message: load ? 'test file failed to run' : name });
        continue;
      }
      inFlutterSummary = false;
    }
    if (NO_TESTS.test(line.trim()) || FLUTTER_NO_TESTS.test(line.trim())) {
      noTests = true;
      continue;
    }
    let f = DART_ANALYZE.exec(line);
    if (f) {
      failures.push({ file: relative(f[2]!, cwd), line: Number(f[3]), code: f[5]!, message: f[4]!.trim() });
      continue;
    }
    f = FLUTTER_ANALYZE.exec(line);
    if (f) {
      failures.push({ file: relative(f[3]!, cwd), line: Number(f[4]), code: f[5]!, message: f[2]!.trim() });
      continue;
    }
    f = FLUTTER_TEST_FAIL.exec(line);
    if (f) {
      flutterProgress.push({ file: relative(f[1]!, cwd), line: null, code: 'test', message: f[2]?.trim() ?? 'test file failed to run' });
      continue;
    }
    let m = TSC_PAREN.exec(line) ?? TSC_PRETTY.exec(line);
    if (m) {
      failures.push({ file: relative(m[1]!, cwd), line: Number(m[2]), code: m[3]!, message: m[4]!.trim() });
      continue;
    }
    m = VITEST_SUITE_FAIL.exec(line);
    if (m) {
      // a test file that failed to load (step 5 F1)
      failures.push({ file: relative(m[1]!, cwd), line: null, code: 'test', message: 'test file failed to run' });
      continue;
    }
    m = VITEST_FAIL.exec(line);
    if (m) {
      failures.push({ file: relative(m[1]!, cwd), line: null, code: 'test', message: m[2]!.split(/\s+>\s+/).join(' › ') });
      continue;
    }
    if (line.trim() === 'Summary of all failing tests') {
      jestSummary = true;
      continue;
    }
    m = JEST_FAIL.exec(line);
    if (m) {
      jestFile = relative(m[1]!, cwd);
      continue;
    }
    m = JEST_TEST.exec(line);
    if (m) {
      if (!jestSummary && jestFile !== null && m[1] !== 'Console') {
        failures.push({ file: jestFile, line: null, code: 'test', message: m[1]! });
      }
      continue;
    }
    m = ESLINT_ERROR.exec(line);
    if (m) {
      if (eslintFile !== null) failures.push({ file: eslintFile, line: Number(m[1]), code: m[3]!, message: m[2]!.trim() });
      continue;
    }
    // ESLint stylish: a non-indented line is the next file header (or ends the block); indented lines (warnings) keep it.
    if (line.trim() === '' || /^\s/.test(line)) continue;
    eslintFile = /^[>✖]/.test(line) ? null : relative(line, cwd);
  }
  // an empty block keeps the progress lines (step 5 F4)
  failures.push(...(flutterSummary !== null && flutterSummary.length > 0 ? flutterSummary : flutterProgress));
  return { failures, noTests };
}

/** `step|file|code|message` — no line number, so a moved error keeps its key (BR3). */
export function failureKey(step: VerifyStepName, f: Failure): string {
  return `${step}|${f.file}|${f.code}|${f.message}`;
}

/** `file(line): code — message`, at most `max` chars (BR8; the caller subtracts its indent, spec mvp-cleanup BR7). */
export function formatFailure(f: Failure, max = MAX_LINE): string {
  const text = `${f.file}${f.line === null ? '' : `(${String(f.line)})`}: ${f.code} — ${f.message}`;
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
