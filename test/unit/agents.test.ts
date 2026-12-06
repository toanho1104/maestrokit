import { describe, expect, it } from 'vitest';
import { AGENT_FLAG_ERROR, AGENT_LABEL, AGENT_PAIR_ERROR, CURSOR_PAIR_ERROR, parseAgentFlag, suggestAgent } from '../../src/core/agents.js';

// Codex support — agent choice (BR1, AC1).
// Changed for Antigravity support (comma list): parseAgentFlag takes a comma list and returns { agents } | { error }.

describe('parseAgentFlag (AC1)', () => {
  it('AC1: claude, codex, both → agent lists; anything else → an error', () => {
    expect(parseAgentFlag('claude')).toEqual({ agents: ['claude'] });
    expect(parseAgentFlag('codex')).toEqual({ agents: ['codex'] });
    expect(parseAgentFlag('both')).toEqual({ agents: ['claude', 'codex'] });
    for (const bad of ['', 'x', 'Codex', ' both']) expect(parseAgentFlag(bad), JSON.stringify(bad)).toEqual({ error: AGENT_FLAG_ERROR });
  });
});

describe('parseAgentFlag — Antigravity and comma lists (Antigravity AC7)', () => {
  it('AC7: antigravity and comma lists → deduped agents in the order claude, codex, antigravity; both = claude,codex', () => {
    expect(parseAgentFlag('antigravity')).toEqual({ agents: ['antigravity'] });
    expect(parseAgentFlag('claude,antigravity')).toEqual({ agents: ['claude', 'antigravity'] });
    expect(parseAgentFlag('antigravity,claude')).toEqual({ agents: ['claude', 'antigravity'] });
    expect(parseAgentFlag('claude,codex')).toEqual({ agents: ['claude', 'codex'] });
    expect(parseAgentFlag('codex,claude,codex')).toEqual({ agents: ['claude', 'codex'] });
    expect(parseAgentFlag('both,claude')).toEqual({ agents: ['claude', 'codex'] });
  });

  it('AC7: codex with antigravity → the pair error; an unknown value → the usage error, which names antigravity', () => {
    for (const pair of ['codex,antigravity', 'antigravity,codex', 'both,antigravity', 'claude,codex,antigravity']) {
      expect(parseAgentFlag(pair), pair).toEqual({ error: AGENT_PAIR_ERROR });
    }
    for (const bad of ['Antigravity', 'gemini', 'claude,x']) expect(parseAgentFlag(bad), bad).toEqual({ error: AGENT_FLAG_ERROR });
    // Changed for Cursor support (AC7): the usage message lists cursor.
    expect(AGENT_FLAG_ERROR).toBe('--agent must be claude, codex, antigravity, cursor or both (comma-separated for several)');
    expect(AGENT_PAIR_ERROR).toBe('--agent cannot combine codex and antigravity yet (both use .agents/skills/)');
    // Changed for Cursor support (AC7): + cursor.
    expect(AGENT_LABEL).toEqual({ claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', cursor: 'Cursor' });
  });
});

describe('parseAgentFlag — Cursor (Cursor AC7)', () => {
  it('AC7: cursor alone and with claude → agents in the order claude, codex, antigravity, cursor', () => {
    expect(parseAgentFlag('cursor')).toEqual({ agents: ['cursor'] });
    expect(parseAgentFlag('cursor,claude')).toEqual({ agents: ['claude', 'cursor'] });
    expect(parseAgentFlag('claude,cursor,cursor')).toEqual({ agents: ['claude', 'cursor'] });
    for (const bad of ['Cursor', 'cursor,']) expect(parseAgentFlag(bad), bad).toEqual({ error: AGENT_FLAG_ERROR });
  });

  it('AC7: cursor with codex or antigravity → the Cursor pair error (checked before the codex + antigravity pair)', () => {
    for (const pair of ['cursor,codex', 'codex,cursor', 'cursor,antigravity', 'both,cursor', 'claude,antigravity,cursor', 'codex,antigravity,cursor']) {
      expect(parseAgentFlag(pair), pair).toEqual({ error: CURSOR_PAIR_ERROR });
    }
    expect(CURSOR_PAIR_ERROR).toBe('--agent cannot combine cursor with codex or antigravity yet (Cursor also reads .agents/skills/)');
  });
});

// Changed for agent polish (AC3, BR3): .cursor/ is a sign; AGENTS.md alone no longer suggests Codex
// (Antigravity and Cursor use it too). Order: .claude/ → claude; .cursor/ → cursor; .codex/ → codex; else claude.
describe('suggestAgent — TTY default from the signs (agent polish AC3, BR3)', () => {
  const no = { claudeDir: false, agentsMd: false, codexDir: false, cursorDir: false };
  it.each([
    ['none → claude', no, 'claude'],
    ['.claude/ wins over every other sign → claude', { claudeDir: true, agentsMd: true, codexDir: true, cursorDir: true }, 'claude'],
    ['.cursor/ alone → cursor', { ...no, cursorDir: true }, 'cursor'],
    ['.cursor/ wins over .codex/ and AGENTS.md → cursor', { ...no, cursorDir: true, codexDir: true, agentsMd: true }, 'cursor'],
    ['.codex/ alone → codex', { ...no, codexDir: true }, 'codex'],
    ['AGENTS.md alone → claude', { ...no, agentsMd: true }, 'claude'],
  ] as const)('AC3: %s', (_name, signs, want) => {
    expect(suggestAgent(signs)).toBe(want);
  });
});
