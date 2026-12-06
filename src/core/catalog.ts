import path from 'node:path';
import { glob } from 'tinyglobby';
import { MaestroError } from './errors.js';

/** A file of the content tree; `rel` is content-root-relative POSIX. */
export interface Item {
  readonly source: string;
  readonly rel: string;
}

export interface SkillItem {
  readonly name: string;
  /** Absolute skill folder (holds SKILL.md). */
  readonly dir: string;
  readonly rel: string;
}

export interface Catalog {
  readonly commands: readonly Item[];
  readonly agents: readonly Item[];
  /** `rules/*.md`, installed to `.claude/rules/`. */
  readonly rules: readonly Item[];
  /** Installed for every project: `agents/*\/skills/*\/`, `shared/*\/`. */
  readonly processSkills: readonly SkillItem[];
  /** Stack skills of `tech/languages|frameworks/` (never `tech/libraries/`). */
  readonly stackSkills: readonly SkillItem[];
  /** Process and stack skills by name (never `tech/libraries/`). */
  readonly skillsByName: ReadonlyMap<string, SkillItem>;
}

const PROCESS_SKILLS = ['agents/*/skills/*/SKILL.md', 'shared/*/SKILL.md'];
const STACK_SKILLS = ['tech/languages/*/*/SKILL.md', 'tech/frameworks/*/*/SKILL.md', 'tech/frameworks/*/*/*/SKILL.md'];

async function find(root: string, patterns: readonly string[]): Promise<string[]> {
  return (await glob([...patterns], { cwd: root, onlyFiles: true, dot: false })).sort();
}

const toItem = (root: string) => (rel: string): Item => ({ source: path.join(root, ...rel.split('/')), rel });

function toSkill(root: string, skillMd: string): SkillItem {
  const rel = path.posix.dirname(skillMd);
  return { name: path.posix.basename(rel), dir: path.join(root, ...rel.split('/')), rel };
}

/** Reads the content tree by convention. */
export async function loadCatalog(contentRoot: string): Promise<Catalog> {
  const commands = (await find(contentRoot, ['commands/mk-*.md'])).map(toItem(contentRoot));
  const agents = (await find(contentRoot, ['agents/*/mk-*.md'])).map(toItem(contentRoot));
  const rules = (await find(contentRoot, ['rules/*.md'])).map(toItem(contentRoot));
  const processSkills = (await find(contentRoot, PROCESS_SKILLS)).map((f) => toSkill(contentRoot, f));
  const stackSkills = (await find(contentRoot, STACK_SKILLS)).map((f) => toSkill(contentRoot, f));

  const skillsByName = new Map<string, SkillItem>();
  for (const skill of [...processSkills, ...stackSkills]) {
    const other = skillsByName.get(skill.name);
    if (other !== undefined) {
      throw new MaestroError('PACKAGE_CONTENT_INVALID', `Two skills are named "${skill.name}"`, {
        paths: [`${other.rel}/`, `${skill.rel}/`],
      });
    }
    skillsByName.set(skill.name, skill);
  }
  return { commands, agents, rules, processSkills, stackSkills, skillsByName };
}
