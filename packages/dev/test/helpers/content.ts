import { readdir, readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import path from 'node:path';
import { REPO_ROOT, toPosix } from './temp.js';

/**
 * Independent view of the product content in this repo, read straight from disk
 * (not through src/core/catalog) so tests do not check the code with itself.
 */
export interface SourceSkill {
  readonly name: string;
  readonly kind: string;
  readonly version: string | undefined;
  /** repo-relative POSIX dir */
  readonly dir: string;
  /** dir-relative POSIX files, sorted */
  readonly files: readonly string[];
  readonly frontmatter: string;
}

export function frontmatterOf(text: string): string | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  return m ? (m[1] ?? '') : null;
}

function field(frontmatter: string, key: string): string | undefined {
  const m = new RegExp(`^${key}:[ \\t]*(.*?)[ \\t]*(?:#.*)?$`, 'm').exec(frontmatter);
  const raw = m?.[1];
  if (raw === undefined || raw === '') return undefined;
  return raw.replace(/^["']|["']$/g, '');
}

async function filesUnder(absDir: string): Promise<string[]> {
  const entries = await readdir(absDir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => toPosix(path.relative(absDir, path.join(e.parentPath, e.name))))
    .sort();
}

async function skillMdFiles(): Promise<string[]> {
  const found: string[] = [];
  for (const top of ['agents', 'shared', 'tech']) {
    const entries = await readdir(path.join(REPO_ROOT, top), { recursive: true, withFileTypes: true });
    for (const e of entries) {
      if (e.isFile() && e.name === 'SKILL.md') found.push(toPosix(path.relative(REPO_ROOT, path.join(e.parentPath, e.name))));
    }
  }
  return found.sort();
}

let cache: Promise<SourceSkill[]> | undefined;

export function sourceSkills(): Promise<SourceSkill[]> {
  return (cache ??= (async () => {
    const skills: SourceSkill[] = [];
    for (const rel of await skillMdFiles()) {
      const text = await readFile(path.join(REPO_ROOT, rel), 'utf8');
      const fm = frontmatterOf(text) ?? '';
      const dir = path.posix.dirname(rel);
      skills.push({
        name: field(fm, 'name') ?? '',
        kind: field(fm, 'kind') ?? '',
        version: field(fm, 'version'),
        dir,
        files: await filesUnder(path.join(REPO_ROOT, dir)),
        frontmatter: fm,
      });
    }
    return skills.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  })());
}

export async function sourceSkill(name: string): Promise<SourceSkill> {
  const skill = (await sourceSkills()).find((s) => s.name === name);
  if (!skill) throw new Error(`no skill named ${name} in the repo`);
  return skill;
}

export async function roleSkillNames(): Promise<string[]> {
  return (await sourceSkills()).filter((s) => s.kind === 'role').map((s) => s.name);
}

/** agents/<role>/mk-<role>.md, repo-relative POSIX, sorted. */
export async function sourceRoleFiles(): Promise<string[]> {
  const out: string[] = [];
  for (const role of await readdir(path.join(REPO_ROOT, 'agents'), { withFileTypes: true })) {
    if (!role.isDirectory()) continue;
    for (const f of await readdir(path.join(REPO_ROOT, 'agents', role.name))) {
      if (/^mk-.*\.md$/.test(f)) out.push(`agents/${role.name}/${f}`);
    }
  }
  return out.sort();
}

/** commands/mk-*.md, repo-relative POSIX, sorted. */
export async function sourceCommandFiles(): Promise<string[]> {
  return (await readdir(path.join(REPO_ROOT, 'commands')))
    .filter((f) => /^mk-.*\.md$/.test(f))
    .map((f) => `commands/${f}`)
    .sort();
}

/** rules/*.md, repo-relative POSIX, sorted ([] when the folder is missing). */
export async function sourceRuleFiles(): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(path.join(REPO_ROOT, 'rules'));
  } catch {
    return [];
  }
  return names.filter((f) => f.endsWith('.md')).map((f) => `rules/${f}`).sort();
}

/**
 * The React Native stack profile as older installs copied it (fixtures/legacy/); the package no longer ships stack profiles.
 * Changed for git-required init (BR2): read only to name the stack skills an old install held.
 */
export const RN_PROFILE_PATH = path.join(REPO_ROOT, 'fixtures', 'legacy', 'react-native-stack.yaml');

interface RawVariant {
  extra_core_skills?: string[];
  task_skills?: string[];
}
interface RawProfile {
  id: string;
  core_skills: string[];
  variants: Record<string, RawVariant>;
}

/** Stack skill names an old install held for a variant, read from the legacy stack.yaml: core + variant extra + variant task skills. */
export async function stackSkillNames(variant: string): Promise<string[]> {
  const profile = parse(await readFile(RN_PROFILE_PATH, 'utf8')) as RawProfile;
  const v = profile.variants[variant];
  if (!v) throw new Error(`stack.yaml has no variant ${variant}`);
  return [...profile.core_skills, ...(v.extra_core_skills ?? []), ...(v.task_skills ?? [])].sort();
}

/** Process (step) skills by convention (BR4): agents/<role>/skills/<name>/ and shared/<name>/ with a SKILL.md. */
export async function processSkillNames(): Promise<string[]> {
  return (await sourceSkills())
    .filter((s) => /^agents\/[^/]+\/skills\/[^/]+$/.test(s.dir) || /^shared\/[^/]+$/.test(s.dir))
    .map((s) => s.name)
    .sort();
}

/** Library skill names (tech/libraries/<ecosystem>/<name>/), never installed (only named for reference). */
export async function librarySkillNames(): Promise<string[]> {
  return (await sourceSkills()).filter((s) => s.dir.startsWith('tech/libraries/')).map((s) => s.name).sort();
}

/** Expected installed targets (project-relative POSIX) for a stack variant, or null for no stack. */
export interface ExpectedInstall {
  /** `.claude/commands/mk-*.md` */
  readonly commands: readonly string[];
  /** `.claude/agents/mk-*.md` */
  readonly agents: readonly string[];
  /** skill names under `.claude/skills/`: none — init installs no stack skill (git-required init BR2); step skills are under `.maestrokit/steps/` */
  readonly skills: readonly string[];
  /** step skill names: folders under `.maestrokit/steps/` (the process skills) */
  readonly steps: readonly string[];
  /** `.claude/rules/*.md` */
  readonly rules: readonly string[];
}

/** What `init` installs for Claude Code. Changed for git-required init (BR2): the same for every project — no stack, no stack skill. */
export async function expectedInstall(): Promise<ExpectedInstall> {
  const commands = (await sourceCommandFiles()).map((f) => `.claude/commands/${path.posix.basename(f)}`).sort();
  const agents = (await sourceRoleFiles()).map((f) => `.claude/agents/${path.posix.basename(f)}`).sort();
  // Changed for step skills out (BR1, BR4): process skills are no longer `.claude/skills/` folders.
  // Changed for git-required init (BR2): stack skills come from the learn step / `skills add`, never from init.
  const skills: string[] = [];
  const steps = await processSkillNames();
  const rules = (await sourceRuleFiles()).map((f) => `.claude/rules/${path.posix.basename(f)}`).sort();
  return { commands, agents, skills, rules, steps };
}

/**
 * Text of mk-plan's first-flow structure item: the `## Structure item` section of mk-plan (when it still has one)
 * plus `references/structure-first.md` (when it exists), so checks hold before and after the item moved there.
 */
export async function planStructureItem(): Promise<string> {
  const read = async (rel: string): Promise<string | null> => {
    try {
      return (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');
    } catch {
      return null;
    }
  };
  const plan = (await read('shared/mk-plan/SKILL.md')) ?? '';
  const lines = plan.split('\n');
  const start = lines.findIndex((l) => l.startsWith('## Structure item'));
  const end = start === -1 ? -1 : lines.findIndex((l, i) => i > start && l.startsWith('## '));
  const fromPlan = start === -1 ? '' : lines.slice(start, end === -1 ? undefined : end).join('\n');
  const reference = (await read('shared/mk-plan/references/structure-first.md')) ?? '';
  return `${fromPlan}\n${reference}`;
}

/** Common choices table text of a core stack skill dir: `references/common-choices.md`, else the skill's `## Common choices`. */
export async function commonChoices(skillDir: string): Promise<string> {
  try {
    return (await readFile(path.join(REPO_ROOT, ...skillDir.split('/'), 'references', 'common-choices.md'), 'utf8')).replace(/\r\n/g, '\n');
  } catch {
    const text = (await readFile(path.join(REPO_ROOT, ...skillDir.split('/'), 'SKILL.md'), 'utf8')).replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const start = lines.findIndex((l) => l.startsWith('## Common choices'));
    if (start === -1) throw new Error(`${skillDir}: no references/common-choices.md and no "## Common choices" section`);
    const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
    return lines.slice(start, end === -1 ? undefined : end).join('\n');
  }
}
