import { describe, expect, it } from 'vitest';
import { removeAgentsBlock, upsertAgentsBlock } from '@maestrokit/core/agents-md.js';
import { AGENTS_CLOSE, AGENTS_OPEN, count } from '../helpers/codex.js';

// Codex support — the maestrokit block in AGENTS.md (BR4, AC4).

const BODY = '# Check, do not guess\n\nDo not state facts from memory.\n';

describe('upsertAgentsBlock / removeAgentsBlock (AC4, BR4)', () => {
  it('AC4: an empty file gets the marked block with the body; removing it leaves nothing', () => {
    const text = upsertAgentsBlock('', BODY);
    expect(text.startsWith(AGENTS_OPEN)).toBe(true);
    expect(text.trimEnd().endsWith(AGENTS_CLOSE)).toBe(true);
    expect(text).toContain('Do not state facts from memory.');
    expect(removeAgentsBlock(text).trim()).toBe('');
  });

  it.each([
    ['with a trailing newline', '# Team rules\n\nUse pnpm.\n'],
    ['without a trailing newline', '# Team rules\nUse pnpm.'],
  ])('AC4: user text %s → block appended after it; removing the block gives the original byte for byte', (_label, original) => {
    const text = upsertAgentsBlock(original, BODY);
    expect(text.startsWith(original)).toBe(true);
    expect(count(text, AGENTS_OPEN)).toBe(1);
    expect(removeAgentsBlock(text)).toBe(original);
  });

  it('AC4: a second upsert replaces the block in place; user text before and after it stays', () => {
    const first = upsertAgentsBlock('A\n', 'old body\n');
    const second = upsertAgentsBlock(`${first}B\n`, 'new body\n');
    expect(second.startsWith('A\n')).toBe(true);
    expect(second.endsWith('B\n')).toBe(true);
    expect(second).toContain('new body');
    expect(second).not.toContain('old body');
    expect(count(second, AGENTS_OPEN)).toBe(1);
    expect(count(second, AGENTS_CLOSE)).toBe(1);
  });
});
