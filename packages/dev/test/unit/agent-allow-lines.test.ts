import { describe, expect, it } from 'vitest';
import { agentAllowLines } from '@maestrokit/core/agents.js';

// agentAllowLines: the "allow these commands" lines printed for agents that cannot be configured from a file;
// shared by init and update, so its text is init's text (plan: init output must not change).

const PREFIXES = ['npx maestrokit', 'git status', 'git diff'];
const ANTIGRAVITY = `  Antigravity asks before each command: allow these in Settings → Allow list: ${PREFIXES.join(', ')}`;
const CURSOR = `  Cursor asks before each command: allow these in its Settings (or .cursor/permissions.json terminalAllowlist): ${PREFIXES.join(', ')}`;

describe('agentAllowLines', () => {
  it('cursor, alone or with Claude Code → the Cursor line init prints; Claude Code and Codex print none', () => {
    expect(agentAllowLines(['cursor'], PREFIXES)).toEqual([CURSOR]);
    expect(agentAllowLines(['claude', 'cursor'], PREFIXES)).toEqual([CURSOR]);
    expect(agentAllowLines(['claude', 'codex'], PREFIXES)).toEqual([]);
  });

  it('antigravity → the Antigravity line init prints; no prefixes → no line', () => {
    expect(agentAllowLines(['claude', 'antigravity'], PREFIXES)).toEqual([ANTIGRAVITY]);
    expect(agentAllowLines(['antigravity'], [])).toEqual([]);
  });
});
