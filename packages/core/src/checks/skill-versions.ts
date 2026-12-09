import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import semver from 'semver';
import { glob } from 'tinyglobby';
import { splitFrontmatter } from '../frontmatter.js';
import { DetectRuleSchema } from '../schemas/skill.js';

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

/** The vibe edition's own tag family: `maestrokit-vibe@<version>` (the dev package uses `v<version>`). */
const VIBE_PACKAGE = 'maestrokit-vibe';
const VIBE_TAG_PREFIX = `${VIBE_PACKAGE}@`;

/** Highest `<prefix>X.Y.Z[-pre]` tag by semver (prefix `v` by default), or null. */
export function latestReleaseTag(tags: readonly string[], prefix = 'v'): string | null {
  let best: string | null = null;
  for (const tag of tags) {
    const v = tag.startsWith(prefix) ? tag.slice(prefix.length) : '';
    if (semver.valid(v) !== v) continue;
    if (best === null || semver.gt(v, best.slice(prefix.length))) best = tag;
  }
  return best;
}

/** The package's own `name`, or null when it has no readable package.json. */
async function packageName(repo: string): Promise<string | null> {
  try {
    const name = (JSON.parse(await readFile(path.join(repo, 'package.json'), 'utf8')) as { name?: unknown }).name;
    return typeof name === 'string' ? name : null;
  } catch {
    return null;
  }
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

const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

/** `repo` relative to the top of its git work tree, POSIX with a trailing slash (`packages/dev/`); '' at the top. */
async function prefixInWorkTree(repo: string): Promise<string> {
  const r = await git(repo, ['rev-parse', '--show-prefix']);
  return r.ok ? r.stdout.trim() : '';
}

/**
 * Whether a skill folder differs from the folder `releasedDir` of `tag` (a path from the top of the work tree).
 * For a tag made before the package moved inside the repository: a path-limited `git diff` would report every
 * file as new, so the files are compared one by one by blob id (work tree content, as git would store it).
 */
async function changedSinceMoved(repo: string, tag: string, releasedDir: string, dir: string): Promise<boolean> {
  const tree = await git(repo, ['ls-tree', '-r', '--full-tree', tag, '--', releasedDir]);
  if (!tree.ok) return true;
  const released = new Map<string, string>();
  for (const line of tree.stdout.split(/\r?\n/)) {
    // "<mode> blob <id>\t<path>"
    const m = /^\S+ \S+ (\S+)\t(.+)$/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined) released.set(m[2].slice(releasedDir.length + 1), m[1]);
  }
  // What git would track: tracked and untracked files that are not ignored and still exist (as in `changedSince`).
  const listed = await git(repo, ['ls-files', '--cached', '--others', '--exclude-standard', '--', dir]);
  if (!listed.ok) return true;
  const files: string[] = [];
  for (const file of new Set(listed.stdout.split(/\r?\n/).filter(Boolean))) {
    if (await exists(path.join(repo, ...file.split('/')))) files.push(file);
  }
  if (files.length !== released.size) return true;
  for (const file of files) {
    const id = await git(repo, ['hash-object', '--', file]);
    if (!id.ok || released.get(file.slice(dir.length + 1)) !== id.stdout.trim()) return true;
  }
  return false;
}

/** Whether the tag's root `package.json` is the package in `repo` (same name): only then a skill may have been released at the old root layout. */
async function sameRootPackage(repo: string, tag: string): Promise<boolean> {
  const root = await git(repo, ['show', `${tag}:package.json`]);
  if (!root.ok) return false;
  try {
    const local = JSON.parse(await readFile(path.join(repo, 'package.json'), 'utf8')) as { name?: unknown };
    return (JSON.parse(root.stdout) as { name?: unknown }).name === local.name;
  } catch {
    return false;
  }
}

/** Skill folders git ignores are build copies (shared content); the package they come from checks them. */
async function ignoredDirs(repo: string, dirs: readonly string[]): Promise<ReadonlySet<string>> {
  if (dirs.length === 0) return new Set();
  const r = await execa('git', ['check-ignore', '--stdin'], { cwd: repo, input: dirs.map((d) => `${d}/`).join('\n'), reject: false });
  return new Set(String(r.stdout).split(/\r?\n/).filter(Boolean).map((d) => d.replace(/\/$/, '')));
}

/**
 * Every skill needs a valid semver `version`; a skill whose files changed since the highest
 * release tag needs a higher version than it had there. Without a tag: format only.
 * `repo` is the package folder; it may sit below the top of the git work tree (`packages/dev`), and a tag made
 * when the package was the repository root still counts as its release.
 */
export async function checkSkillVersions(repo: string): Promise<SkillVersionReport> {
  const skillFiles = (await glob(SKILL_ROOTS, { cwd: repo, onlyFiles: true })).sort();
  const tagPrefix = (await packageName(repo)) === VIBE_PACKAGE ? VIBE_TAG_PREFIX : 'v';
  const tags = await git(repo, ['tag', '--list', `${tagPrefix}*`]);
  const tag = tags.ok ? latestReleaseTag(tags.stdout.split(/\r?\n/).filter(Boolean), tagPrefix) : null;
  const prefix = tag === null ? '' : await prefixInWorkTree(repo);
  const problems: SkillVersionProblem[] = [];
  const rootLayout = tag !== null && prefix !== '' && (await sameRootPackage(repo, tag));
  const ignored = await ignoredDirs(repo, skillFiles.map((f) => path.posix.dirname(f)));

  for (const file of skillFiles) {
    const dir = path.posix.dirname(file);
    if (ignored.has(dir)) continue;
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
    let released = await git(repo, ['show', `${tag}:${prefix}${file}`]);
    let changed: boolean;
    if (released.ok) {
      changed = await changedSince(repo, tag, dir);
    } else {
      // Not at this path in the tag: released when the package was the repository root, or added since.
      released = rootLayout ? await git(repo, ['show', `${tag}:${file}`]) : released;
      if (!released.ok) continue; // added after the release
      changed = await changedSinceMoved(repo, tag, dir, dir);
    }
    if (!changed) continue;
    const before = frontmatterField(released.stdout, 'version');
    const releasedVersion = before !== undefined && semver.valid(before) === before ? before : '0.0.0';
    if (!semver.gt(current, releasedVersion)) {
      problems.push({ kind: 'not-bumped', skill, dir, released: releasedVersion, current, tag });
    }
  }
  return { tag, checked: skillFiles.length - ignored.size, problems };
}
