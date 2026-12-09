import type { Edition } from './edition.js';

/** The coding agents the engine knows; an edition installs for some of them. */
export type AgentId = 'claude' | 'codex' | 'antigravity' | 'cursor';

/** Install and output order. */
const AGENT_ORDER: readonly AgentId[] = ['claude', 'codex', 'antigravity', 'cursor'];

/** Agent names in output. */
export const AGENT_LABEL: Record<AgentId, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', cursor: 'Cursor' };

/** The `--agent` usage error of an edition that installs for `agents`. */
export function agentFlagError(agents: readonly AgentId[]): string {
  const names = AGENT_ORDER.filter((a) => agents.includes(a));
  const both = names.includes('claude') && names.includes('codex');
  return `--agent must be ${names.join(', ')}${both ? ' or both' : ''}${names.length > 1 ? ' (comma-separated for several)' : ''}`;
}
/** The error of an edition with every agent. */
export const AGENT_FLAG_ERROR = agentFlagError(AGENT_ORDER);
/** Codex and Antigravity both read `.agents/skills/` but need different text. */
export const AGENT_PAIR_ERROR = '--agent cannot combine codex and antigravity yet (both use .agents/skills/)';
/** Cursor also reads `.agents/skills/`: a Codex or Antigravity flow there would be a second, different skill of the same name. */
export const CURSOR_PAIR_ERROR = '--agent cannot combine cursor with codex or antigravity yet (Cursor also reads .agents/skills/)';

/** Agents in install order without repeats; cursor with codex or antigravity, or codex with antigravity → a pair error. */
export function checkAgents(agents: readonly AgentId[], edition: Edition): { agents: AgentId[] } | { error: string } {
  if (agents.some((a) => !edition.agents.includes(a))) return { error: agentFlagError(edition.agents) };
  const out = AGENT_ORDER.filter((a) => agents.includes(a));
  const dotAgents = out.includes('codex') || out.includes('antigravity');
  if (out.includes('cursor') && dotAgents) return { error: CURSOR_PAIR_ERROR };
  return out.includes('codex') && out.includes('antigravity') ? { error: AGENT_PAIR_ERROR } : { agents: out };
}

/** `--agent` value (one name, `both` = claude,codex, or a comma list of them) → agent list, or the usage error. */
export function parseAgentFlag(value: string, edition: Edition): { agents: AgentId[] } | { error: string } {
  const picked: AgentId[] = [];
  for (const part of value.split(',')) {
    if (part === 'both') picked.push('claude', 'codex');
    else if ((AGENT_ORDER as readonly string[]).includes(part)) picked.push(part as AgentId);
    else return { error: agentFlagError(edition.agents) };
  }
  return checkAgents(picked, edition);
}

/** Signs of an agent already used in the project. */
export interface AgentSigns {
  readonly claudeDir: boolean;
  /** kept for callers; no longer decides (Codex, Antigravity and Cursor all read AGENTS.md) */
  readonly agentsMd: boolean;
  readonly codexDir: boolean;
  readonly cursorDir: boolean;
}

/** Default of the init question: `.claude/` → Claude Code, else `.cursor/` → Cursor, else `.codex/` → Codex, else Claude Code. */
export function suggestAgent(signs: AgentSigns): AgentId {
  if (signs.claudeDir) return 'claude';
  if (signs.cursorDir) return 'cursor';
  return signs.codexDir ? 'codex' : 'claude';
}

/** Agents of an install record; a record from before Codex support means Claude Code. */
export const recordAgents = (agents: readonly AgentId[] | undefined): AgentId[] => (agents === undefined ? ['claude'] : [...agents]);

/** The "allow these commands" lines for agents whose command approvals the toolkit cannot write (init and update output). */
export function agentAllowLines(agents: readonly AgentId[], prefixes: readonly string[]): string[] {
  if (prefixes.length === 0) return [];
  const list = prefixes.join(', ');
  return [
    ...(agents.includes('antigravity') ? [`  Antigravity asks before each command: allow these in Settings → Allow list: ${list}`] : []),
    ...(agents.includes('cursor') ? [`  Cursor asks before each command: allow these in its Settings (or .cursor/permissions.json terminalAllowlist): ${list}`] : []),
  ];
}
