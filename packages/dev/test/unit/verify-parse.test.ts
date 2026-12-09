import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { failureKey, formatFailure, parseOutput, type Failure } from '@maestrokit/core/verify-parse.js';
import { newFailures } from '@maestrokit/core/verify-baseline.js';
import { REPO_ROOT } from '../helpers/temp.js';

// Captured tool output (verify baseline, BR5). `<CWD>/x/y` → absolute native path under CWD.
const CWD = path.resolve(path.sep, 'home', 'dev', 'app');
async function captured(name: string): Promise<string> {
  const text = await readFile(path.join(REPO_ROOT, 'fixtures', 'verify-output', name), 'utf8');
  return text.replace(/<CWD>\/(\S+)/g, (_m, rel: string) => path.join(CWD, ...rel.split('/')));
}
const ESC = String.fromCharCode(0x1b);
const crlf = (text: string): string => text.replace(/\r?\n/g, '\r\n');
const pick = (fs: readonly Failure[]): [string, number | null, string, string][] => fs.map((f) => [f.file, f.line, f.code, f.message]);

describe('parseOutput — tsc (BR5, AC6)', () => {
  it('AC6: `file(l,c): error TSn: msg` → file, line, code, first message line', async () => {
    const r = parseOutput(await captured('tsc.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual([
      ['src/a.ts', 3, 'TS2322', "Type 'string' is not assignable to type 'number'."],
      ['app/(tabs)/index.tsx', 12, 'TS2345', "Argument of type '{ id: number; }' is not assignable to parameter of type 'Props'."],
    ]);
  });

  it('AC6: `file:l:c - error TSn: msg` (pretty form) parses the same way', async () => {
    const r = parseOutput(await captured('tsc-pretty.txt'), CWD);
    expect(pick(r.failures)).toEqual([
      ['src/a.ts', 3, 'TS2322', "Type 'string' is not assignable to type 'number'."],
      ['src/b.ts', 10, 'TS2304', "Cannot find name 'foo'."],
    ]);
  });

  it('AC6: ANSI colour codes are stripped before parsing', () => {
    const coloured = `${ESC}[96msrc/a.ts${ESC}[0m:${ESC}[93m3${ESC}[0m:${ESC}[93m7${ESC}[0m - ${ESC}[91merror${ESC}[0m${ESC}[90m TS2322: ${ESC}[0mType 'string' is not assignable to type 'number'.\n`;
    expect(pick(parseOutput(coloured, CWD).failures)).toEqual([['src/a.ts', 3, 'TS2322', "Type 'string' is not assignable to type 'number'."]]);
  });

  it('AC6: CRLF output and `\\` separators → POSIX project-relative file', () => {
    const out = crlf('src\\screens\\Home.tsx(4,2): error TS2304: Cannot find name \'foo\'.\n');
    expect(pick(parseOutput(out, CWD).failures)).toEqual([['src/screens/Home.tsx', 4, 'TS2304', "Cannot find name 'foo'."]]);
  });

  it('AC6: an absolute path inside cwd becomes project-relative', () => {
    const abs = path.join(CWD, 'src', 'a.ts');
    const r = parseOutput(`${abs}(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n`, CWD);
    expect(r.failures.map((f) => f.file)).toEqual(['src/a.ts']);
  });
});

describe('parseOutput — ESLint stylish (BR5, AC6)', () => {
  it('AC6: file header + `l:c error msg rule` → errors only, rule as code, warnings ignored', async () => {
    const r = parseOutput(await captured('eslint-stylish.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual([
      ['src/App.tsx', 3, '@typescript-eslint/no-unused-vars', "'x' is assigned a value but never used"],
      [
        'src/App.tsx',
        12,
        'react-hooks/rules-of-hooks',
        'React Hook "useState" is called conditionally. React Hooks must be called in the exact same order in every component render',
      ],
      ['app/(tabs)/index.tsx', 1, 'no-unused-vars', "'React' is defined but never used"],
    ]);
  });

  it('AC6: CRLF ESLint output parses to the same failures', async () => {
    const text = await captured('eslint-stylish.txt');
    expect(pick(parseOutput(crlf(text), CWD).failures)).toEqual(pick(parseOutput(text, CWD).failures));
  });
});

describe('parseOutput — Jest (BR5, AC6)', () => {
  it('AC6: `● a › b` failed tests → code test, message joined with ` › `, line null, file from the FAIL header', async () => {
    const r = parseOutput(await captured('jest-fail.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual([
      ['src/sum.test.js', null, 'test', 'sum › adds 1 + 2'],
      ['src/sum.test.js', null, 'test', 'sum › nested › handles negatives'],
    ]);
  });

  it('AC6: `● Console` blocks are not failures', async () => {
    const r = parseOutput(await captured('jest-fail.txt'), CWD);
    expect(r.failures.map((f) => f.message)).not.toContain('Console');
  });

  it('AC6: "Summary of all failing tests" does not count a failure twice', async () => {
    const r = parseOutput(await captured('jest-summary.txt'), CWD);
    expect(pick(r.failures)).toEqual([
      ['src/sum.test.js', null, 'test', 'sum › adds 1 + 2'],
      ['src/other.test.js', null, 'test', 'other › works'],
    ]);
  });
});

describe('parseOutput — Vitest (BR5, AC6)', () => {
  it('AC6: `FAIL file > a > b` → file, code test, message joined with ` › `, line null', async () => {
    const r = parseOutput(await captured('vitest-fail.txt'), CWD);
    expect(r.noTests).toBe(false);
    expect(pick(r.failures)).toEqual([
      ['src/sum.test.ts', null, 'test', 'sum › adds 1 + 2'],
      ['src/sum.test.ts', null, 'test', 'sum › nested › handles negatives'],
    ]);
  });
});

describe('parseOutput — Vitest suite-level failure (step 5 F1)', () => {
  it('F1: ` FAIL  file [ file ]` (a test file that fails to load) is a failure of that file', () => {
    const out = ' FAIL  src/new.test.ts [ src/new.test.ts ]\nError: Cannot find module \'./feature.js\'\n';
    const r = parseOutput(out, CWD);
    expect(r.failures.map((f) => [f.file, f.code])).toEqual([['src/new.test.ts', 'test']]);
  });
});

describe('parseOutput — no tests (BR7, AC8)', () => {
  it.each(['jest-no-tests.txt', 'vitest-no-tests.txt'])('AC8: %s → noTests true, no failures', async (name) => {
    const r = parseOutput(await captured(name), CWD);
    expect(r).toEqual({ failures: [], noTests: true, unread: [] });
  });

  it('AC8: failing tests → noTests false', async () => {
    expect(parseOutput(await captured('vitest-fail.txt'), CWD).noTests).toBe(false);
  });
});

describe('parseOutput — unparsed output (BR6)', () => {
  // script-fixes plan: the unread error lines are part of the result
  it.each([
    ['', []],
    ['Error: something exploded\n    at main (x.js:1:1)\n', ['Error: something exploded']],
    ['npm ERR! missing script: lint\n', []],
  ])('BR6: %j → no failures, noTests false', (text, unread) => {
    expect(parseOutput(text, CWD)).toEqual({ failures: [], noTests: false, unread });
  });
});

describe('failureKey (BR3)', () => {
  const f: Failure = { file: 'src/a.ts', line: 3, code: 'TS2322', message: "Type 'string' is not assignable to type 'number'." };

  it('BR3: key = step|file|code|message', () => {
    expect(failureKey('typecheck', f)).toBe("typecheck|src/a.ts|TS2322|Type 'string' is not assignable to type 'number'.");
  });

  it('AC4: the line number is not part of the key', () => {
    expect(failureKey('typecheck', { ...f, line: 8 })).toBe(failureKey('typecheck', f));
  });

  it('BR3: the step is part of the key', () => {
    expect(failureKey('lint', f)).not.toBe(failureKey('typecheck', f));
  });
});

describe('formatFailure (BR8, AC9)', () => {
  it('AC9: `file(line): code — message`', () => {
    expect(formatFailure({ file: 'src/a.ts', line: 3, code: 'TS2322', message: 'Bad type.' })).toBe('src/a.ts(3): TS2322 — Bad type.');
  });

  it('AC9: a long message is cut so the whole line is at most 160 chars', () => {
    const out = formatFailure({ file: 'src/a.ts', line: 3, code: 'TS2322', message: 'x'.repeat(400) });
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.startsWith('src/a.ts(3): TS2322 — xxx')).toBe(true);
  });

  it('AC9: a test failure (line null) still names file and message within 160 chars', () => {
    const out = formatFailure({ file: 'src/sum.test.ts', line: null, code: 'test', message: 'sum › adds 1 + 2' });
    expect(out).toContain('src/sum.test.ts');
    expect(out).toContain('sum › adds 1 + 2');
    expect(out).not.toContain('null');
    expect(out.length).toBeLessThanOrEqual(160);
  });
});

describe('newFailures — multiset diff (BR3, AC3, AC5)', () => {
  const a: Failure = { file: 'src/a.ts', line: 3, code: 'TS2322', message: 'Bad type.' };
  const b: Failure = { file: 'src/b.ts', line: 1, code: 'TS2304', message: "Cannot find name 'foo'." };
  const base = (keys: string[], failed = true) => ({ failed, parsed: true, keys });

  it('BR2: no baseline step → every failure is new', () => {
    expect(newFailures('typecheck', [a, b], undefined)).toEqual({ fresh: [a, b], preExisting: 0 });
  });

  it('AC2: same failures as the baseline → none new, all pre-existing', () => {
    expect(newFailures('typecheck', [a], base([failureKey('typecheck', a)]))).toEqual({ fresh: [], preExisting: 1 });
  });

  it('AC3: a failure in another file is new', () => {
    expect(newFailures('typecheck', [a, b], base([failureKey('typecheck', a)]))).toEqual({ fresh: [b], preExisting: 1 });
  });

  it('AC4: same failure on another line → pre-existing', () => {
    expect(newFailures('typecheck', [{ ...a, line: 8 }], base([failureKey('typecheck', a)]))).toEqual({ fresh: [], preExisting: 1 });
  });

  it('AC5: 2 in the baseline, 3 now → 1 new', () => {
    const k = failureKey('typecheck', a);
    const now = [a, { ...a, line: 9 }, { ...a, line: 20 }];
    const r = newFailures('typecheck', now, base([k, k]));
    expect(r.fresh).toHaveLength(1);
    expect(r.preExisting).toBe(2);
  });

  it('BR3: fewer failures than the baseline → none new; preExisting counts only what is still there', () => {
    const k = failureKey('typecheck', a);
    expect(newFailures('typecheck', [a], base([k, k, failureKey('typecheck', b)]))).toEqual({ fresh: [], preExisting: 1 });
  });

  it('BR3: a key saved under another step does not match', () => {
    expect(newFailures('typecheck', [a], base([failureKey('lint', a)]))).toEqual({ fresh: [a], preExisting: 0 });
  });
});

// MVP cleanup BR7 / AC7: `formatFailure(f, max = 160)`.
describe('formatFailure — max length (mvp-cleanup BR7, AC7)', () => {
  const long: Failure = { file: 'src/a.ts', line: 3, code: 'TS2322', message: 'x'.repeat(400) };

  it('AC7: default max stays 160', () => {
    expect(formatFailure(long).length).toBe(160);
  });

  it('AC7: max 158 → at most 158 chars, so a 2-space indent keeps the line ≤ 160', () => {
    const out = formatFailure(long, 158);
    expect(out.length).toBeLessThanOrEqual(158);
    expect(`  ${out}`.length).toBeLessThanOrEqual(160);
    expect(out.startsWith('src/a.ts(3): TS2322 — xxx')).toBe(true);
  });

  it('BR7: a short line is not changed by max', () => {
    expect(formatFailure({ file: 'src/a.ts', line: 3, code: 'TS2322', message: 'Bad type.' }, 158)).toBe('src/a.ts(3): TS2322 — Bad type.');
  });
});

// MVP cleanup BR9 / AC9: Vitest project labels `|name|` after FAIL.
describe('parseOutput — Vitest project labels (mvp-cleanup BR9, AC9)', () => {
  const plain = ' FAIL  src/a.test.ts > a > b\nAssertionError: x\n';

  it.each(['|unit|', '|@mk/integration|', '|my-project_1|'])('AC9: ` FAIL  %s src/a.test.ts > a > b` parses like the unlabelled line', (label) => {
    const labelled = parseOutput(` FAIL  ${label} src/a.test.ts > a > b\nAssertionError: x\n`, CWD);
    expect(pick(labelled.failures)).toEqual([['src/a.test.ts', null, 'test', 'a › b']]);
    expect(labelled.failures).toEqual(parseOutput(plain, CWD).failures);
  });

  it('AC9: a labelled suite-load failure ` FAIL  |unit| file [ file ]` parses like the unlabelled one', () => {
    const labelled = parseOutput(" FAIL  |unit| src/new.test.ts [ src/new.test.ts ]\nError: Cannot find module './feature.js'\n", CWD);
    const unlabelled = parseOutput(" FAIL  src/new.test.ts [ src/new.test.ts ]\nError: Cannot find module './feature.js'\n", CWD);
    expect(labelled.failures).toEqual(unlabelled.failures);
    expect(labelled.failures.map((f) => [f.file, f.code])).toEqual([['src/new.test.ts', 'test']]);
  });

  it('BR9: the label is not part of the key', () => {
    const [f] = parseOutput(' FAIL  |unit| src/a.test.ts > a > b\n', CWD).failures;
    expect(f).toBeDefined();
    expect(failureKey('test', f!)).toBe('test|src/a.test.ts|test|a › b');
  });

  it('AC9: coloured labelled output (ANSI) parses the same', () => {
    const coloured = ` ${ESC}[31mFAIL${ESC}[39m  ${ESC}[44m|unit|${ESC}[49m src/a.test.ts ${ESC}[2m>${ESC}[22m a ${ESC}[2m>${ESC}[22m b\n`;
    expect(pick(parseOutput(coloured, CWD).failures)).toEqual([['src/a.test.ts', null, 'test', 'a › b']]);
  });

  it('AC9: CRLF labelled output with an absolute path → project-relative', () => {
    const abs = path.join(CWD, 'src', 'a.test.ts');
    expect(pick(parseOutput(crlf(` FAIL  |unit| ${abs} > a > b\n`), CWD).failures)).toEqual([['src/a.test.ts', null, 'test', 'a › b']]);
  });
});
