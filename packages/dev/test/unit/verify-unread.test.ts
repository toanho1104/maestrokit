import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BaselineSchema } from '@maestrokit/core/schemas/verify-baseline.js';
import { baselineCount, BASELINE_FILE, readBaseline, writeBaseline } from '@maestrokit/core/verify-baseline.js';
import { normalizeUnread, parseOutput } from '@maestrokit/core/verify-parse.js';
import type { VerifyReport } from '@maestrokit/core/verify.js';
import { makeTempDir, REPO_ROOT, removeDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// script-fixes plan: unread error lines, the baseline `commit` and `unread` fields.
const CWD = path.resolve(path.sep, 'home', 'dev', 'app');
const ESC = String.fromCharCode(0x1b);
const captured = (name: string): Promise<string> => readFile(path.join(REPO_ROOT, 'fixtures', 'verify-output', name), 'utf8');

describe('parseOutput — unread error lines (script-fixes plan, AC7)', () => {
  it('AC7: the out-of-memory FATAL line next to a tsc error → unread has it; the tsc line is read', () => {
    const r = parseOutput("src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\nFATAL: out of memory in worker\n", CWD);
    expect(r.failures).toHaveLength(1);
    expect(r.unread).toEqual(['FATAL: out of memory in worker']);
  });

  it.each([
    ['error', 'Error: cannot read config'],
    ['fatal', 'fatal: not a git repository'],
    ['exception', 'Unhandled exception in thread main'],
    ['panic', 'PANIC: worker died'],
  ])('plan: a line with the word %s (any case) is unread', (_w, line) => {
    expect(parseOutput(`${line}\n`, CWD).unread).toEqual([line]);
  });

  it.each(['RangeError: Maximum call stack size exceeded', 'Found 2 errors in 2 files.', 'npm ERR! missing script: lint', 'all good'])(
    'plan: %j is not an error line (whole words only)',
    (line) => {
      expect(parseOutput(`${line}\n`, CWD).unread).toEqual([]);
    },
  );

  it('plan: lines consumed by a parse rule are not unread (captured tsc output)', async () => {
    expect(parseOutput(await captured('tsc.txt'), CWD).unread).toEqual([]);
  });

  it('plan: ESLint stylish error rows are read, not unread', async () => {
    const unread = parseOutput(await captured('eslint-stylish.txt'), CWD).unread;
    expect(unread.filter((l) => l.includes('is assigned a value') || l.includes('is defined but never used') || l.includes('rules-of-hooks'))).toEqual([]);
  });

  it('plan: digits → #, whitespace collapsed, trimmed', () => {
    expect(parseOutput('  FATAL:   out of memory\tin worker 3  \n', CWD).unread).toEqual(['FATAL: out of memory in worker #']);
  });

  it('plan: ANSI colour codes are stripped', () => {
    expect(parseOutput(`${ESC}[31mError: boom${ESC}[39m\n`, CWD).unread).toEqual(['Error: boom']);
  });

  it('plan: deduped and sorted', () => {
    const r = parseOutput('panic: b\nError: a 1\nError: a 2\npanic: b\n', CWD);
    expect(r.unread).toEqual(['Error: a #', 'panic: b']);
  });

  it('plan: CRLF output gives the same unread lines', () => {
    expect(parseOutput('Error: boom\r\nFATAL: x\r\n', CWD).unread).toEqual(['Error: boom', 'FATAL: x']);
  });

  it('plan: no output → unread []', () => {
    expect(parseOutput('', CWD).unread).toEqual([]);
  });
});

describe('normalizeUnread (script-fixes plan)', () => {
  it('plan: digits → #, whitespace collapsed, trimmed', () => {
    expect(normalizeUnread('  Error:  worker 3   at line 5 ')).toBe('Error: worker # at line #');
  });

  it('plan: same-length numbers normalize to the same text', () => {
    expect(normalizeUnread('FATAL: heap 12 MB, pid 4567')).toBe(normalizeUnread('FATAL: heap 98 MB, pid 1234'));
  });
});

describe('baseline schema — commit and unread (script-fixes plan)', () => {
  const step = { failed: true, parsed: true, keys: [], exitCode: 2 };

  it('plan: commit string, commit null and no commit are all valid', () => {
    for (const commit of ['0123abc', null, undefined]) {
      const data = { version: 1, steps: { typecheck: step }, ...(commit === undefined ? {} : { commit }) };
      expect(BaselineSchema.safeParse(data).success, String(commit)).toBe(true);
    }
  });

  it('plan: a step with and without `unread` is valid', () => {
    expect(BaselineSchema.safeParse({ version: 1, steps: { typecheck: { ...step, unread: ['Error: x'] } } }).success).toBe(true);
    expect(BaselineSchema.safeParse({ version: 1, steps: { typecheck: step } }).success).toBe(true);
  });

  it('plan: `unread` must be strings, `commit` a string or null', () => {
    expect(BaselineSchema.safeParse({ version: 1, steps: { typecheck: { ...step, unread: [1] } } }).success).toBe(false);
    expect(BaselineSchema.safeParse({ version: 1, commit: 5, steps: {} }).success).toBe(false);
  });
});

describe('baselineCount (script-fixes plan)', () => {
  it('plan: counts every key of every step', () => {
    expect(baselineCount({ version: 1, steps: { typecheck: { failed: true, parsed: true, keys: ['a', 'a'] }, lint: { failed: false, parsed: true, keys: [] }, test: { failed: true, parsed: true, keys: ['t'] } } })).toBe(3);
  });

  it('plan: no steps → 0', () => {
    expect(baselineCount({ version: 1, steps: {} })).toBe(0);
  });
});

describe('writeBaseline(cwd, report, commit) (script-fixes plan, BR4)', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const d of dirs.splice(0)) await removeDir(d);
  });
  const report: VerifyReport = {
    steps: [
      { name: 'typecheck', command: 'tsc', status: 'fail', exitCode: 2, tail: [], failures: [{ file: 'src/a.ts', line: 1, code: 'TS1', message: 'm' }], preExisting: 0, parsed: true, unread: ['FATAL: out of memory in worker'] },
      { name: 'lint', command: 'eslint', status: 'pass', exitCode: 0, tail: [], failures: [], preExisting: 0, parsed: true, unread: [] },
    ],
    ok: false,
    interrupted: false,
    baseline: false,
    warning: null,
  };
  async function written(commit: string | null): Promise<{ commit?: unknown; steps: Record<string, { unread?: string[] }> }> {
    const dir = await makeTempDir('mk-baseline-');
    dirs.push(dir);
    await mkdir(path.join(dir, '.maestrokit'), { recursive: true });
    expect(await writeBaseline(dir, report, commit)).toBe(1);
    expect((await readBaseline(dir, maestrokit.name)).warning).toBeNull();
    return JSON.parse(await readFile(path.join(dir, ...BASELINE_FILE.split('/')), 'utf8')) as { commit?: unknown; steps: Record<string, { unread?: string[] }> };
  }

  it('BR4: stores the commit', async () => {
    expect((await written('0123456789abcdef0123456789abcdef01234567')).commit).toBe('0123456789abcdef0123456789abcdef01234567');
  });

  it('BR4: stores `commit: null`', async () => {
    expect(await written(null)).toHaveProperty('commit', null);
  });

  it('plan: stores the unread lines of a failed step', async () => {
    expect((await written(null)).steps.typecheck?.unread).toEqual(['FATAL: out of memory in worker']);
  });
});
