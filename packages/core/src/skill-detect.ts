import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Catalog } from './catalog.js';
import { languageOf, type ProjectFacts } from './detect.js';
import { MaestroError } from './errors.js';
import { splitFrontmatter } from './frontmatter.js';
import { DetectRuleSchema, type DetectRule } from './schemas/skill.js';

export type { DetectRule } from './schemas/skill.js';

export interface Suggestion {
  readonly skill: string;
  readonly reason: string;
}

const pct = (n: number): string => `${Math.round(n)} %`;

/** Why `rule` matches the project, or null. */
function match(rule: DetectRule, facts: ProjectFacts): string | null {
  if ('files' in rule) {
    const names = new Set(rule.files.map(languageOf).filter((n) => n !== undefined));
    const langs = facts.languages.filter((l) => names.has(l.name));
    const share = langs.reduce((sum, l) => sum + l.share, 0);
    if (langs.length === 0 || share < (rule.min_share ?? 0)) return null;
    return `${langs.map((l) => l.name).join(', ')} ${pct(share)} of the code`;
  }
  if (rule.manifest === 'package.json') {
    const m = facts.manifests.find((x) => x.kind === 'package.json' && x.dependencies.includes(rule.dependency));
    return m === undefined ? null : `${m.path} has ${rule.dependency}`;
  }
  const m = facts.manifests.find((x) => x.kind === 'pubspec.yaml' && x.flutterSdk === true && !(rule.not_plugin === true && x.plugin === true));
  return m === undefined ? null : `${m.path} is a Flutter ${m.plugin === true ? 'plugin' : 'app'}`;
}

/** Stack skills whose `detect:` matches and that are not installed yet, by name (BR4, BR5). */
export function suggestSkills(
  skills: readonly { name: string; detect: readonly DetectRule[] }[],
  facts: ProjectFacts,
  installed: ReadonlySet<string>,
): Suggestion[] {
  const out: Suggestion[] = [];
  for (const skill of skills) {
    if (installed.has(skill.name)) continue;
    for (const rule of skill.detect) {
      const reason = match(rule, facts);
      if (reason !== null) {
        out.push({ skill: skill.name, reason });
        break;
      }
    }
  }
  return out.sort((a, b) => (a.skill < b.skill ? -1 : 1));
}

export interface UncoveredLanguage {
  readonly language: string;
  /** Whole percent of the code. */
  readonly share: number;
}

/** Languages a manifest kind stands for (a skill matched through it covers them). */
const MANIFEST_LANGUAGES: Readonly<Record<string, readonly string[]>> = {
  'package.json': ['JavaScript', 'TypeScript'],
  'pubspec.yaml': ['Dart'],
};

/** Languages (share ≥ `floor` %) that no shipped stack skill covers and no own `<language>-core` skill is installed for (AC6). */
export function uncoveredLanguages(
  skills: readonly { name: string; detect: readonly DetectRule[] }[],
  facts: ProjectFacts,
  installed: ReadonlySet<string>,
  floor = 10,
): UncoveredLanguage[] {
  const covered = new Set<string>();
  for (const skill of skills) {
    for (const rule of skill.detect) {
      if ('files' in rule) {
        for (const ext of rule.files) {
          const name = languageOf(ext);
          if (name !== undefined) covered.add(name);
        }
      } else if (match(rule, facts) !== null) {
        for (const name of MANIFEST_LANGUAGES[rule.manifest] ?? []) covered.add(name);
      }
    }
  }
  return facts.languages
    .filter((l) => l.share >= floor && !covered.has(l.name) && !installed.has(`${l.name.toLowerCase()}-core`))
    .map((l) => ({ language: l.name, share: Math.round(l.share) }));
}

/** The `detect:` rules of every stack skill in the catalog (a skill without `detect:` gets none). */
export async function stackSkillRules(catalog: Catalog): Promise<{ name: string; detect: DetectRule[] }[]> {
  const out: { name: string; detect: DetectRule[] }[] = [];
  for (const skill of catalog.stackSkills) {
    const data = splitFrontmatter(await readFile(path.join(skill.dir, 'SKILL.md'), 'utf8'))?.data;
    const raw = typeof data === 'object' && data !== null ? (data as Record<string, unknown>).detect : undefined;
    const parsed = DetectRuleSchema.array().safeParse(raw ?? []);
    if (!parsed.success) throw new MaestroError('PACKAGE_CONTENT_INVALID', `Skill ${skill.name} has an invalid detect:`, { paths: [`${skill.rel}/SKILL.md`] });
    out.push({ name: skill.name, detect: parsed.data });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}
