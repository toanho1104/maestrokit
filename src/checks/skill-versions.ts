import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import semver from 'semver';
import { glob } from 'tinyglobby';
import { splitFrontmatter } from '../core/frontmatter.js';
import { DetectRuleSchema } from '../core/schemas/skill.js';

export type SkillVersionProblem =
  | { readonly kind: 'missing-version' | 'invalid-version' | 'invalid-detect'; readonly skill: string; readonly dir: string }
  | {
      readonly kind: 'not-bumped';
      readonly skill: string;
      readonly dir: string;
      readonly released: string;
      readonly current: string;
      readonly tag: string;
    };

export interface SkillVersionReport {
  readonly tag: string | null;
  readonly checked: number;
  readonly problems: readonly SkillVersionProblem[];
}

const SKILL_ROOTS = ['agents/**/SKILL.md', 'shared/**/SKILL.md', 'tech/**/SKILL.md'];

/** Highest `vX.Y.Z[-pre]` tag by semver, or null. */
export function latestReleaseTag(tags: readonly string[]): string | null {
  let best: string | null = null;
  for (const tag of tags) {
    const v = tag.startsWith('v') ? tag.slice(1) : '';
    if (semver.valid(v) !== v) continue;
    if (best === null || semver.gt(v, best.slice(1))) best = tag;
  }
  return best;
}

function frontmatterField(text: string, key: string): string | undefined {
  const data = splitFrontmatter(text)?.data;
  if (typeof data !== 'object' || data === null) return undefined;
  const value = (data as Record<string, unknown>)[key];
  if (typeof value === 'string') return value;
  return typeof value === 'number' ? String(value) : undefined;
}

/** `detect:` absent, or a non-empty list of valid rules (BR4). */
function detectValid(text: string): boolean {
  const data = splitFrontmatter(text)?.data;
  if (typeof data !== 'object' || data === null || !('detect' in data)) return true;
  const detect = (data as Record<string, unknown>).detect;
  return Array.isArray(detect) && detect.length > 0 && detect.every((rule) => DetectRuleSchema.safeParse(rule).success);
}

async function git(cwd: string, args: readonly string[]): Promise<{ ok: boolean; stdout: string }> {
  const r = await execa('git', [...args], { cwd, reject: false });
  return { ok: r.exitCode === 0, stdout: String(r.stdout) };
}

/** Whether a skill folder differs from `tag` (committed, staged, unstaged or new untracked files). */
async function changedSince(repo: string, tag: string, dir: string): Promise<boolean> {
  const diff = await execa('git', ['diff', '--quiet', tag, '--', dir], { cwd: repo, reject: false });
  if (diff.exitCode === 1) return true;
  const untracked = await git(repo, ['ls-files', '--others', '--exclude-standard', '--', dir]);
  return untracked.stdout.trim() !== '';
}

/**
 * Every skill needs a valid semver `version`; a skill whose files changed since the highest
 * release tag needs a higher version than it had there. Without a tag: format only.
 */
export async function checkSkillVersions(repo: string): Promise<SkillVersionReport> {
  const skillFiles = (await glob(SKILL_ROOTS, { cwd: repo, onlyFiles: true })).sort();
  const tags = await git(repo, ['tag', '--list', 'v*']);
  const tag = tags.ok ? latestReleaseTag(tags.stdout.split(/\r?\n/).filter(Boolean)) : null;
  const problems: SkillVersionProblem[] = [];

  for (const file of skillFiles) {
    const dir = path.posix.dirname(file);
    const text = await readFile(path.join(repo, ...file.split('/')), 'utf8');
    const skill = frontmatterField(text, 'name') ?? path.posix.basename(dir);
    const current = frontmatterField(text, 'version');
    if (current === undefined) {
      problems.push({ kind: 'missing-version', skill, dir });
      continue;
    }
    if (semver.valid(current) !== current) {
      problems.push({ kind: 'invalid-version', skill, dir });
      continue;
    }
    if (!detectValid(text)) problems.push({ kind: 'invalid-detect', skill, dir });
    if (tag === null) continue;
    const released = await git(repo, ['show', `${tag}:${file}`]);
    if (!released.ok) continue; // added after the release
    if (!(await changedSince(repo, tag, dir))) continue;
    const before = frontmatterField(released.stdout, 'version');
    const releasedVersion = before !== undefined && semver.valid(before) === before ? before : '0.0.0';
    if (!semver.gt(current, releasedVersion)) {
      problems.push({ kind: 'not-bumped', skill, dir, released: releasedVersion, current, tag });
    }
  }
  return { tag, checked: skillFiles.length, problems };
}
