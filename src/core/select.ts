import path from 'node:path';
import type { Catalog } from './catalog.js';
import { MaestroError } from './errors.js';
import type { DetectedStack } from './stack.js';

export type InstallKind = 'command' | 'agent' | 'skill';

export interface InstallItem {
  /** Absolute source file (command, agent) or folder (skill). */
  readonly source: string;
  /** Project-relative POSIX target; a skill target is its folder without a trailing slash. */
  readonly target: string;
  readonly kind: InstallKind;
}

/** Stack skill names: core + variant extra + variant task skills (plan P3). */
function stackSkillNames(stack: DetectedStack): string[] {
  const variant = stack.profile.variants[stack.variant];
  return [...stack.profile.core_skills, ...(variant?.extra_core_skills ?? []), ...(variant?.task_skills ?? [])];
}

/** What init installs for this stack, sorted by target (BR4, AC14). */
export function selectInstall(catalog: Catalog, stack: DetectedStack | null): InstallItem[] {
  const items: InstallItem[] = [
    ...catalog.commands.map((c) => ({ source: c.source, target: `.claude/commands/${path.posix.basename(c.rel)}`, kind: 'command' as const })),
    ...catalog.agents.map((a) => ({ source: a.source, target: `.claude/agents/${path.posix.basename(a.rel)}`, kind: 'agent' as const })),
  ];
  const skills = new Set(catalog.processSkills.map((s) => s.name));
  if (stack !== null) {
    for (const name of stackSkillNames(stack)) {
      if (!catalog.skillsByName.has(name)) {
        throw new MaestroError('PACKAGE_CONTENT_INVALID', `Stack ${stack.id} names a missing skill "${name}"`);
      }
      skills.add(name);
    }
  }
  for (const name of skills) {
    const skill = catalog.skillsByName.get(name);
    if (skill !== undefined) items.push({ source: skill.dir, target: `.claude/skills/${name}`, kind: 'skill' });
  }
  return items.sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : 0));
}
