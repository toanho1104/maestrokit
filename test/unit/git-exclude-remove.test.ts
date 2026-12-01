import { describe, expect, it } from 'vitest';
import { EXCLUDE_BEGIN, EXCLUDE_END, removeExcludeBlock, upsertExcludeBlock } from '../../src/core/git-exclude.js';

// Spec 2026-12-01-update-uninstall BR6, plan P4: uninstall removes the maestrokit exclude block.
const BLOCK = [EXCLUDE_BEGIN, '/.maestrokit/', '/.claude/skills/mk-plan/', EXCLUDE_END].join('\n');

describe('removeExcludeBlock (BR6, P4)', () => {
  it('AC8: text with only the block → empty text', () => {
    expect(removeExcludeBlock(`${BLOCK}\n`)).toBe('');
  });

  it('AC8: user lines before and after the block are kept in order', () => {
    expect(removeExcludeBlock(`# mine\n*.local\n${BLOCK}\nbuild/\n`)).toBe('# mine\n*.local\nbuild/\n');
  });

  it('AC8: the blank line right after the block goes with it', () => {
    expect(removeExcludeBlock(`# mine\n${BLOCK}\n\nbuild/\n`)).toBe('# mine\nbuild/\n');
  });

  it('AC8: text without a block is returned unchanged', () => {
    expect(removeExcludeBlock('# mine\n*.local\n')).toBe('# mine\n*.local\n');
    expect(removeExcludeBlock('')).toBe('');
  });

  it.each([
    ['empty', ''],
    ['user lines', '# git ls-files --others --exclude-from=.git/info/exclude\n*.local\n'],
    ['CRLF user lines', '# mine\r\n*.local\r\n'],
  ])('AC8: removing the block init added restores the original text (%s)', (_label, original) => {
    const withBlock = upsertExcludeBlock(original, ['/.maestrokit/', '/.claude/settings.local.json']);
    expect(removeExcludeBlock(withBlock)).toBe(original);
  });
});
