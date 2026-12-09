import { describe, expect, it } from 'vitest';
import { normalizeUnread } from '@maestrokit/core/verify-parse.js';

// An unread error line that differs from the baseline only in a temp folder path or a hex id is the same line.
const same = (a: string, b: string): void => {
  expect(normalizeUnread(a)).toBe(normalizeUnread(b));
};

describe('normalizeUnread — temp folder paths', () => {
  it.each([
    ['/tmp/', 'Error: cannot open /tmp/tmp.AbCdEf/out.log', 'Error: cannot open /tmp/tmp.QwErTy/out.log'],
    ['/var/folders/ (macOS)', 'Error: cannot open /var/folders/_1/xy_z/T/abcDEF/out.log', 'Error: cannot open /var/folders/k9/pq_r/T/ghiJKL/out.log'],
    ['/private/var/folders/ (macOS)', 'Error: cannot open /private/var/folders/_1/xy_z/T/abcDEF/out.log', 'Error: cannot open /private/var/folders/k9/pq_r/T/ghiJKL/out.log'],
    ['Windows AppData\\Local\\Temp', 'Error: cannot open C:\\Users\\me\\AppData\\Local\\Temp\\abcXYZ\\out.log', 'Error: cannot open C:\\Users\\me\\AppData\\Local\\Temp\\qrsUVW\\out.log'],
    ['quoted path', "Error: cannot open '/tmp/tmp.AbCdEf/out.log' for writing", "Error: cannot open '/tmp/tmp.QwErTy/out.log' for writing"],
    ['the whole path to the next space', 'FATAL: lock held /tmp/jest_rs/abc/cache.lock now', 'FATAL: lock held /tmp/jest_xy/def/other.lock now'],
  ])('AC1: two lines that differ only in a temp path under %s compare equal', (_where, a, b) => {
    same(a, b);
  });
});

describe('normalizeUnread — hex ids', () => {
  it.each([
    ['request id', 'Error: request 9f3ac2e1b7 failed', 'Error: request 0b1d77ffe2 failed'],
    ['short git sha (7)', 'fatal: bad object abc1def', 'fatal: bad object fed2cba'],
    ['full git sha (40)', 'fatal: bad object 3f786850e387550fdab836ed7e6dc881de23001b', 'fatal: bad object a94a8fe5ccb19ba61c4c0873d391e987982fbbd3'],
    ['0x address', 'panic: segfault at 0x7ffd5a2bce10', 'panic: segfault at 0x7ffcab11eef0'],
    ['letters-only hex id', 'Error: session deadbeef expired', 'Error: session cafebabe expired'],
  ])('AC2: two lines that differ only in a hex id (%s) compare equal', (_kind, a, b) => {
    same(a, b);
  });
});

describe('normalizeUnread — other words still differ', () => {
  it('AC3: different file names still differ', () => {
    expect(normalizeUnread('Error: cannot open config.json')).not.toBe(normalizeUnread('Error: cannot open package.json'));
  });

  it('AC3: a path that only contains a tmp folder (not under /tmp/) keeps its file name', () => {
    expect(normalizeUnread('Error: cannot open src/tmp/config.json')).not.toBe(normalizeUnread('Error: cannot open src/tmp/package.json'));
  });

  it('AC3: words after a temp path still differ', () => {
    expect(normalizeUnread('Error: /tmp/tmp.AbCdEf/out.log denied')).not.toBe(normalizeUnread('Error: /tmp/tmp.AbCdEf/out.log missing'));
  });

  it('AC3: short words made of hex letters are not changed', () => {
    expect(normalizeUnread('Error: added face to decade bead')).toBe('Error: added face to decade bead');
  });

  it('AC3: a short hex-looking word (< 7 chars) still differs', () => {
    expect(normalizeUnread('Error: unknown key abcdef')).not.toBe(normalizeUnread('Error: unknown key fedcba'));
  });
});

describe('normalizeUnread — existing behavior kept', () => {
  it('AC4: digits → #, whitespace collapsed, trimmed', () => {
    expect(normalizeUnread('  FATAL:   out of memory\tin worker 3   at line 25 ')).toBe('FATAL: out of memory in worker # at line #');
  });

  it('AC4: numbers of any length compare equal (digits → #)', () => {
    same('Error: took 12 ms in pid 345', 'Error: took 1234567 ms in pid 98765432');
  });
});
