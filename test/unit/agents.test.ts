import { describe, expect, it } from 'vitest';
import { parseAgentFlag, suggestAgent } from '../../src/core/agents.js';

// Codex support — agent choice (BR1, AC1).

describe('parseAgentFlag (AC1)', () => {
  it('AC1: claude, codex, both → agent lists; anything else → null', () => {
    expect(parseAgentFlag('claude')).toEqual(['claude']);
    expect(parseAgentFlag('codex')).toEqual(['codex']);
    expect([...(parseAgentFlag('both') ?? [])].sort()).toEqual(['claude', 'codex']);
    for (const bad of ['', 'x', 'Codex', 'claude,codex', ' both']) expect(parseAgentFlag(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('suggestAgent — TTY default from the signs (AC1, BR1)', () => {
  it('AC1: .claude/ → claude; AGENTS.md or .codex/ alone → codex; both kinds or none → claude', () => {
    const rows: [{ claudeDir: boolean; agentsMd: boolean; codexDir: boolean }, string][] = [
      [{ claudeDir: false, agentsMd: false, codexDir: false }, 'claude'],
      [{ claudeDir: true, agentsMd: false, codexDir: false }, 'claude'],
      [{ claudeDir: false, agentsMd: true, codexDir: false }, 'codex'],
      [{ claudeDir: false, agentsMd: false, codexDir: true }, 'codex'],
      [{ claudeDir: false, agentsMd: true, codexDir: true }, 'codex'],
      [{ claudeDir: true, agentsMd: true, codexDir: true }, 'claude'],
    ];
    for (const [signs, want] of rows) expect(suggestAgent(signs), JSON.stringify(signs)).toBe(want);
  });
});
