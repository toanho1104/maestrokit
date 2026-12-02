/** The coding agents maestrokit installs for. */
export type AgentId = 'claude' | 'codex';

export const AGENT_FLAG_ERROR = '--agent must be claude, codex or both';

/** `--agent` value → agent list; anything else → null. */
export function parseAgentFlag(value: string): AgentId[] | null {
  if (value === 'claude') return ['claude'];
  if (value === 'codex') return ['codex'];
  if (value === 'both') return ['claude', 'codex'];
  return null;
}

/** Signs of an agent already used in the project. */
export interface AgentSigns {
  readonly claudeDir: boolean;
  readonly agentsMd: boolean;
  readonly codexDir: boolean;
}

/** Default of the init question: Codex only when the project shows Codex signs and no `.claude/`. */
export function suggestAgent(signs: AgentSigns): AgentId {
  return !signs.claudeDir && (signs.agentsMd || signs.codexDir) ? 'codex' : 'claude';
}

/** Agents of an install record; a record from before Codex support means Claude Code. */
export const recordAgents = (agents: readonly AgentId[] | undefined): AgentId[] => (agents === undefined ? ['claude'] : [...agents]);
