import path from 'node:path';
import type { VerifyStepName } from './verify.js';

/** One error read from a tool's output. */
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
  /** Jest "No tests found" / Vitest "No test files found" */
  readonly noTests: boolean;
  /** error-looking lines no rule read (`normalizeUnread`), deduped and sorted */
  readonly unread: string[];
}

const MAX_LINE = 160;
/** A line that reports an error in words a parser rule may not know. */
const ERROR_WORD = /\b(error|fatal|exception|panic)\b/i;
/**
 * A count line (tsc `Found 2 errors`, ESLint `✖ 1 problem (1 error, …)`, Vitest `Errors  1 error`): it changes,
 * even from plural to singular, when a known error is fixed, so it never counts as a new error line.
 */
const COUNT_LINE = /\b\d+\s+(?:errors?|exceptions?|panics?|fatal)\b/i;
/** ANSI colour codes (ESC [ … letter), stripped before parsing. */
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
/** `flutter test` prints `00:00 +0: No tests ran.`. */
const FLUTTER_NO_TESTS = /^(?:\d+:\d+ \+\d+(?: ~\d+)?(?: -\d+)?: )?No tests ran\.$/;
/** `dart analyze`: `  error - lib/a.dart:2:19 - message - rule` — location before the message. */
const DART_ANALYZE = /^\s*(error|warning|info)\s+-\s+(\S+?):(\d+):\d+\s+-\s+(.+?)\s+-\s+([a-z0-9_]+)\s*$/;
/** `  error • message • lib/a.dart:8:22 • rule`; ` - ` on terminals without Unicode. */
const FLUTTER_ANALYZE = /^\s*(error|warning|info)\s+(?:•|-)\s+(.+?)\s+(?:•|-)\s+(\S+?):(\d+):\d+\s+(?:•|-)\s+([a-z0-9_]+)\s*$/;
/** A line of the `Failing tests:` block at the end of `flutter test`. */
const FLUTTER_SUMMARY_LINE = /^\s+(.+?\.dart): (.+?)\s*$/;
/** `00:02 +0 -2: test/a_test.dart: name [E]`; `loading <file> [E]` = load failure. */
const FLUTTER_TEST_FAIL = /^\d+:\d+ \+\d+(?: ~\d+)? -\d+: (?:loading )?(.+?\.dart)(?:: (.+?))? \[E\]\s*$/;

/** Absolute paths → relative to `cwd`; `\` → `/`. */
function relative(file: string, cwd: string): string {
  const trimmed = file.trim();
  const rel = path.isAbsolute(trimmed) ? path.relative(cwd, trimmed) : trimmed;
  return rel.replace(/\\/g, '/');
}

/** Reads tsc, ESLint stylish, Jest, Vitest, `flutter analyze` and `flutter test` failures from one step's output; unknown text → none. */
export function parseOutput(output: string, cwd: string): ParsedOutput {
  const lines = output.replace(ANSI, '').split(/\r?\n/);
  const failures: Failure[] = [];
  let noTests = false;
  let eslintFile: string | null = null;
  let jestFile: string | null = null;
  let jestSummary = false;
  /** flutter test: `[E]` progress lines, replaced by the `Failing tests:` block when there is one */
  const flutterProgress: Failure[] = [];
  let flutterSummary = null as Failure[] | null; // set inside readLine: keep the union type
  let inFlutterSummary = false;

  const unread = new Set<string>();
  /** Reads one line; false when no rule used it. */
  const readLine = (line: string): boolean => {
    if (line.trim() === 'Failing tests:') {
      flutterSummary = [];
      inFlutterSummary = true;
      return true;
    }
    if (inFlutterSummary) {
      const s = FLUTTER_SUMMARY_LINE.exec(line);
      if (s) {
        const name = s[2]!;
        const load = name === `loading ${s[1]!}`; // not a test named "loading …" (step 5 F3)
        flutterSummary?.push({ file: relative(s[1]!, cwd), line: null, code: 'test', message: load ? 'test file failed to run' : name });
        return true;
      }
      inFlutterSummary = false;
    }
    if (NO_TESTS.test(line.trim()) || FLUTTER_NO_TESTS.test(line.trim())) {
      noTests = true;
      return true;
    }
    let f = DART_ANALYZE.exec(line);
    if (f) {
      failures.push({ file: relative(f[2]!, cwd), line: Number(f[3]), code: f[5]!, message: f[4]!.trim() });
      return true;
    }
    f = FLUTTER_ANALYZE.exec(line);
    if (f) {
      failures.push({ file: relative(f[3]!, cwd), line: Number(f[4]), code: f[5]!, message: f[2]!.trim() });
      return true;
    }
    f = FLUTTER_TEST_FAIL.exec(line);
    if (f) {
      flutterProgress.push({ file: relative(f[1]!, cwd), line: null, code: 'test', message: f[2]?.trim() ?? 'test file failed to run' });
      return true;
    }
    let m = TSC_PAREN.exec(line) ?? TSC_PRETTY.exec(line);
    if (m) {
      failures.push({ file: relative(m[1]!, cwd), line: Number(m[2]), code: m[3]!, message: m[4]!.trim() });
      return true;
    }
    m = VITEST_SUITE_FAIL.exec(line);
    if (m) {
      // a test file that failed to load (step 5 F1)
      failures.push({ file: relative(m[1]!, cwd), line: null, code: 'test', message: 'test file failed to run' });
      return true;
    }
    m = VITEST_FAIL.exec(line);
    if (m) {
      failures.push({ file: relative(m[1]!, cwd), line: null, code: 'test', message: m[2]!.split(/\s+>\s+/).join(' › ') });
      return true;
    }
    if (line.trim() === 'Summary of all failing tests') {
      jestSummary = true;
      return true;
    }
    m = JEST_FAIL.exec(line);
    if (m) {
      jestFile = relative(m[1]!, cwd);
      return true;
    }
    m = JEST_TEST.exec(line);
    if (m) {
      if (!jestSummary && jestFile !== null && m[1] !== 'Console') {
        failures.push({ file: jestFile, line: null, code: 'test', message: m[1]! });
      }
      return true;
    }
    m = ESLINT_ERROR.exec(line);
    if (m) {
      if (eslintFile !== null) failures.push({ file: eslintFile, line: Number(m[1]), code: m[3]!, message: m[2]!.trim() });
      return true;
    }
    // ESLint stylish: a non-indented line is the next file header (or ends the block); indented lines (warnings) keep it.
    if (line.trim() === '' || /^\s/.test(line)) return false;
    eslintFile = /^[>✖]/.test(line) ? null : relative(line, cwd);
    return false; // a header guess is not a read error line
  };
  for (const line of lines) {
    if (!readLine(line) && ERROR_WORD.test(line) && !COUNT_LINE.test(line)) unread.add(normalizeUnread(line));
  }
  // an empty block keeps the progress lines (step 5 F4)
  failures.push(...(flutterSummary !== null && flutterSummary.length > 0 ? flutterSummary : flutterProgress));
  return { failures, noTests, unread: [...unread].sort() };
}

/** An absolute path in a temp folder (to the next space or quote): its folder names are random on every run. */
const TEMP_PATH = /(?<![\w./\\-])(?:(?:\/private)?\/var\/folders\/[^\s'"`]+|\/tmp\/[^\s'"`]+|[A-Za-z]:\\Users\\[^\\\s'"`]+\\AppData\\Local\\Temp\\[^\s'"`]+)/g;
/** A hex id of at least 7 characters (git sha, request id, `0x` address). */
const HEX_ID = /\b(?:0x)?[0-9a-f]{7,}\b/gi;

/**
 * Temp paths → `<tmp>`, hex ids → `#`, digits → `#`, whitespace collapsed, trimmed: the same message with other
 * numbers, ids or temp folders compares equal.
 */
export function normalizeUnread(line: string): string {
  return line.replace(TEMP_PATH, '<tmp>').replace(HEX_ID, '#').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

/** `step|file|code|message` — no line number, so a moved error keeps its key. */
export function failureKey(step: VerifyStepName, f: Failure): string {
  return `${step}|${f.file}|${f.code}|${f.message}`;
}

/** `file(line): code — message`, at most `max` chars (the caller subtracts its indent). */
export function formatFailure(f: Failure, max = MAX_LINE): string {
  const text = `${f.file}${f.line === null ? '' : `(${String(f.line)})`}: ${f.code} — ${f.message}`;
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
