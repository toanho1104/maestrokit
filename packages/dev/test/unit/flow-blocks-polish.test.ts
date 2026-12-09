import { describe, expect, it } from 'vitest';
import { ANTIGRAVITY_FLOW_BLOCK, antigravitySkillFromSource } from '@maestrokit/core/antigravity.js';
import { CODEX_FLOW_BLOCK, codexSkillFromSource } from '@maestrokit/core/codex.js';
import { CURSOR_FLOW_BLOCK, cursorSkillFromSource } from '@maestrokit/core/cursor.js';
import { bodyOf } from '../helpers/codex.js';

// Agent polish — flow blocks of Codex, Antigravity and Cursor (BR1, BR2; AC1, AC2).

const FLOW_SOURCE = ['---', 'description: Build one feature.', '---', '', '# mk-feat', 'Input: `$ARGUMENTS`.', ''].join('\n');

describe('tester model note in the Antigravity and Cursor flow blocks (AC1, BR1)', () => {
  it.each([
    ['Antigravity', ANTIGRAVITY_FLOW_BLOCK, '.agents/agents/mk-tester.md'],
    ['Cursor', CURSOR_FLOW_BLOCK, '.cursor/agents/mk-tester.md'],
  ])('AC1: the %s block names `model:` in the subagent file and says testerModel does not apply', (_agent, block, file) => {
    expect(block).toContain('model:');
    expect(block).toContain(file);
    expect(block).toContain('testerModel');
    expect(block).toMatch(/does not apply/);
  });

  it.each([
    ['Antigravity', antigravitySkillFromSource('flow', 'mk-feat', FLOW_SOURCE, 'commands/mk-feat.md')],
    ['Cursor', cursorSkillFromSource('flow', 'mk-feat', FLOW_SOURCE, 'commands/mk-feat.md')],
  ])('AC1: the installed %s flow skill carries the tester model note', (_agent, text) => {
    const body = bodyOf(text);
    expect(body).toContain('model:');
    expect(body).toContain('testerModel');
  });
});

describe('/clear → new chat line in the Codex, Antigravity and Cursor flow blocks (AC2, BR2)', () => {
  it.each([
    ['Codex', CODEX_FLOW_BLOCK],
    ['Antigravity', ANTIGRAVITY_FLOW_BLOCK],
    ['Cursor', CURSOR_FLOW_BLOCK],
  ])('AC2: the %s block says to start a new chat where the flow says /clear, and that it continues from Next:', (_agent, block) => {
    expect(block).toContain('/clear');
    expect(block).toMatch(/new chat/i);
    expect(block).toContain('Next:');
  });

  it.each([
    ['Codex', codexSkillFromSource('flow', 'mk-feat', FLOW_SOURCE, 'commands/mk-feat.md')],
    ['Antigravity', antigravitySkillFromSource('flow', 'mk-feat', FLOW_SOURCE, 'commands/mk-feat.md')],
    ['Cursor', cursorSkillFromSource('flow', 'mk-feat', FLOW_SOURCE, 'commands/mk-feat.md')],
  ])('AC2: the installed %s flow skill carries the new-chat line', (_agent, text) => {
    const body = bodyOf(text);
    expect(body).toContain('/clear');
    expect(body).toMatch(/new chat/i);
    expect(body).toContain('Next:');
  });
});
