import path from 'node:path';
import type { Catalog } from './catalog.js';

/** Claude Code: command, agent, rule, skill · Codex: codex-skill (a folder under `.agents/skills/`), codex-file, codex-agent (a `.codex/agents/*.toml` file, flow editions) · Antigravity: antigravity-skill (a folder), antigravity-agent (a file) · Cursor: cursor-skill, cursor-agent. */
export type InstallKind = 'command' | 'agent' | 'rule' | 'skill' | 'codex-skill' | 'codex-file' | 'codex-agent' | 'antigravity-skill' | 'antigravity-agent' | 'cursor-skill' | 'cursor-agent';

/** Kinds whose target is a folder. */
export const isFolderKind = (kind: InstallKind): boolean => kind === 'skill' || kind === 'codex-skill' || kind === 'antigravity-skill' || kind === 'cursor-skill';

export interface InstallItem {
  /** Absolute source file (command, agent, rule, Codex flow/rules/agent skill) or folder (skill, Codex skill); '' for a generated codex-file. */
  readonly source: string;
  /** Project-relative POSIX target; a skill target is its folder without a trailing slash. */
  readonly target: string;
  readonly kind: InstallKind;
}

/** What init / update install into the agent folders, sorted by target: flows, agent, rules and the chosen stack skills; process skills are step files (install-set), not items. */
export function selectInstall(catalog: Catalog, extraSkills: readonly string[] = []): InstallItem[] {
  const items: InstallItem[] = [
    ...catalog.commands.map((c) => ({ source: c.source, target: `.claude/commands/${path.posix.basename(c.rel)}`, kind: 'command' as const })),
    ...catalog.agents.map((a) => ({ source: a.source, target: `.claude/agents/${path.posix.basename(a.rel)}`, kind: 'agent' as const })),
    ...catalog.rules.map((r) => ({ source: r.source, target: `.claude/rules/${path.posix.basename(r.rel)}`, kind: 'rule' as const })),
  ];
  const skills = new Set<string>();
  const processNames = new Set(catalog.processSkills.map((s) => s.name));
  // stack skills from the record or `skills add`; one this package no longer ships is dropped
  for (const name of extraSkills) if (catalog.skillsByName.has(name) && !processNames.has(name)) skills.add(name);
  for (const name of skills) {
    const skill = catalog.skillsByName.get(name);
    if (skill !== undefined) items.push({ source: skill.dir, target: `.claude/skills/${name}`, kind: 'skill' });
  }
  return items.sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : 0));
}
