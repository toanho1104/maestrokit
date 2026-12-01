import { describe, expect, it } from 'vitest';
import { escapeGitPattern, upsertExcludeBlock } from '../../src/core/git-exclude.js';

const BEGIN = /^# >>> maestrokit/;
const END = /^# <<< maestrokit/;
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n');
const beginCount = (text: string): number => lines(text).filter((l) => BEGIN.test(l)).length;
const blockOf = (text: string): string[] => {
  const all = lines(text);
  const start = all.findIndex((l) => BEGIN.test(l));
  const end = all.findIndex((l) => END.test(l));
  if (start < 0 || end < start) throw new Error(`no maestrokit block in:\n${text}`);
  return all.slice(start + 1, end);
};
const ENTRIES = ['.maestrokit/', '.claude/agents/mk-tester.md', '.claude/skills/mk-rules/'];

describe('upsertExcludeBlock (BR8, P5)', () => {
  it('AC10: empty text → one marked block holding exactly the entries, ending in a newline', () => {
    const text = upsertExcludeBlock('', ENTRIES);
    expect(beginCount(text)).toBe(1);
    expect(lines(text).filter((l) => END.test(l))).toHaveLength(1);
    expect(blockOf(text)).toEqual(ENTRIES);
    expect(text.endsWith('\n')).toBe(true);
  });

  it('AC10: keeps existing lines byte-for-byte before the block', () => {
    const existing = '# git ls-files --others --exclude-from=.git/info/exclude\n*.local\n';
    const text = upsertExcludeBlock(existing, ENTRIES);
    expect(text.startsWith(existing)).toBe(true);
    expect(blockOf(text)).toEqual(ENTRIES);
  });

  it('AC10: existing text without a trailing newline is not glued to the block', () => {
    const text = upsertExcludeBlock('secret.txt', ENTRIES);
    expect(lines(text)[0]).toBe('secret.txt');
    expect(blockOf(text)).toEqual(ENTRIES);
  });

  it('AC10: replaces an existing maestrokit block instead of adding a second one', () => {
    const once = upsertExcludeBlock('before\n', ['/old/']);
    const text = upsertExcludeBlock(`${once}after\n`, ENTRIES);
    expect(beginCount(text)).toBe(1);
    expect(blockOf(text)).toEqual(ENTRIES);
    expect(text).not.toContain('/old/');
    expect(text.indexOf('before')).toBeLessThan(text.search(/# >>> maestrokit/));
    expect(text).toContain('after');
  });

  it('AC10: is idempotent', () => {
    const once = upsertExcludeBlock('x\n', ENTRIES);
    expect(upsertExcludeBlock(once, ENTRIES)).toBe(once);
  });
});

describe('escapeGitPattern (BR1, P1)', () => {
  it.each([
    ['a*b/', 'a\\*b/'],
    ['x?/', 'x\\?/'],
    ['back\\slash/', 'back\\\\slash/'],
    ['trail /', 'trail\\ /'],
  ])('AC2: escapes %j as %j', (input, expected) => {
    expect(escapeGitPattern(input)).toBe(expected);
  });

  it('AC2: escapes [ and leaves ] alone (apps/[mobile]/ → apps/\\[mobile]/)', () => {
    expect(escapeGitPattern('apps/[mobile]/')).toBe('apps/\\[mobile]/');
  });

  it('AC2: a prefix without specials is returned unchanged (slashes, inner spaces, dots, dashes)', () => {
    for (const plain of ['', 'apps/mobile/', 'my app/', 'pkg-1.2/sub_dir/']) {
      expect(escapeGitPattern(plain), plain).toBe(plain);
    }
  });

  it('AC2: upsertExcludeBlock stays a plain line writer — entries are written verbatim, never escaped', () => {
    const entries = ['/a*b/.maestrokit/', '/x?/y', '/[m]/'];
    expect(blockOf(upsertExcludeBlock('', entries))).toEqual(entries);
  });
});
