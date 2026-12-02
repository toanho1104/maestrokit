import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadCatalog } from './catalog.js';
import type { AgentId } from './agents.js';
import { allowPrefixes, allowRules } from './claude-settings.js';
import { CODEX_RULES_PATH, CODEX_SKILLS_DIR, codexRulesText, codexSkillFromSource, OPENAI_YAML, OPENAI_YAML_PATH, type CodexSourceKind } from './codex.js';
import { splitFrontmatter } from './frontmatter.js';
import { escapeGitPattern } from './git-exclude.js';
import { sha256File, sha256Text } from './hash.js';
import { readProject, readPubspec, type Project } from './project.js';
import type { ProjectManifest } from './schemas/manifest.js';
import { isFolderKind, selectInstall, type InstallItem, type InstallKind } from './select.js';
import { installedSkillText } from './skill-frontmatter.js';
import { detectStack, loadStackProfiles, profileSource, type DetectedStack } from './stack.js';

export const MAESTROKIT_DIR = '.maestrokit';
export const RECORD_PATH = `${MAESTROKIT_DIR}/install.json`;
export const CONFIG_PATH = `${MAESTROKIT_DIR}/config.yml`;
export const STACK_PATH = `${MAESTROKIT_DIR}/stack.yaml`;
export const NO_GIT_WARNING = 'not a git repository — files are not hidden from git';

/** `1 skill`, `2 skills`. */
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Project-relative POSIX → absolute. */
export const abs = (root: string, rel: string): string => path.join(root, ...rel.split('/'));

export async function exists(p: string): Promise<boolean> {
  try {
    await lstat(p);
    return true;
  } catch {
    return false; // ENOENT, or ENOTDIR when a parent is a file: the target can still be tried
  }
}

/** Files under a folder, folder-relative POSIX, sorted. */
export async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
}

/** One file the package installs: project-relative target, sha256 of the installed content, and `source` or `text` (never neither). */
export interface SetFile {
  readonly path: string;
  /** Absolute file copied as is; absent for generated files (`text` only). */
  readonly source?: string;
  readonly sha256: string;
  /** Installed content when it differs from `source` (a skill's SKILL.md with trimmed frontmatter, every generated Codex file). */
  readonly text?: string;
}

/** The rule installed as the AGENTS.md block for Codex (always on) instead of a skill. */
const AGENTS_MD_RULE = 'mk-ask';

/** What `init` would install in `dir` now. */
export interface InstallSet {
  readonly project: Project;
  readonly stack: DetectedStack | null;
  /** stack warnings only (no-stack, basic support); git and settings warnings are the caller's */
  readonly warnings: string[];
  readonly items: InstallItem[];
  /** every file of `items` plus `.maestrokit/stack.yaml`, sorted by path (not config.yml, not install.json) */
  readonly files: SetFile[];
  readonly stackSource: string | undefined;
  /** `Bash(<prefix>:*)` rules for `.claude/settings.local.json` */
  readonly allow: string[];
  readonly agents: readonly AgentId[];
  /** Body of the AGENTS.md block (Codex), or null without Codex. */
  readonly agentsMdBody: string | null;
}

const byPath = <T extends { path: string }>(a: T, b: T): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Why no stack was found; any pubspec.yaml already gives a stack. */
function noStackWarning(manifest: ProjectManifest | null): string {
  const tail = 'installed without stack skills';
  if (manifest !== null) return `no React Native or Expo project found in package.json — ${tail}`;
  return `no package.json or pubspec.yaml here — ${tail}`;
}

/** Kinds with basic support only. */
function basicSupportWarning(stack: DetectedStack): string | null {
  if (stack.id === 'flutter' && stack.variant === 'plugin') return 'Flutter plugins have basic support only (dart-core, flutter-testing)';
  if (stack.id === 'dart') return 'pure Dart packages have basic support only (dart-core)';
  return null;
}

const STACK_NAMES: Readonly<Record<string, string>> = { 'react-native': 'React Native', flutter: 'Flutter', dart: 'Dart' };

export function stackLabel(stack: { readonly id: string; readonly variant: string } | null): string {
  if (stack === null) return 'none';
  const name = STACK_NAMES[stack.id] ?? stack.id;
  return `${name} (${stack.variant})`;
}

const posix = (root: string, file: string): string => path.relative(root, file).split(path.sep).join('/');
const baseName = (target: string): string => path.posix.basename(target, '.md');

/** Codex skill items made from the Claude Code items (same sources), sorted by target; mk-ask is left for AGENTS.md. */
function codexItems(claude: readonly InstallItem[]): { item: InstallItem; from: CodexSourceKind }[] {
  const out: { item: InstallItem; from: CodexSourceKind }[] = [];
  const add = (from: CodexSourceKind, name: string, source: string): void => {
    out.push({ item: { source, target: `${CODEX_SKILLS_DIR}/${name}`, kind: 'codex-skill' }, from });
  };
  for (const i of claude) {
    if (i.kind === 'command') add('flow', baseName(i.target), i.source);
    else if (i.kind === 'agent') add('agent', baseName(i.target), i.source);
    else if (i.kind === 'rule' && baseName(i.target) !== AGENTS_MD_RULE) add('rules', baseName(i.target), i.source);
    else if (i.kind === 'skill') add('skill', path.posix.basename(i.target), i.source);
  }
  return out.sort((a, b) => (a.item.target < b.item.target ? -1 : a.item.target > b.item.target ? 1 : 0));
}

const textFile = (p: string, text: string): SetFile => ({ path: p, sha256: sha256Text(text), text });

/** Files of one Codex skill: SKILL.md generated, references copied, agents/openai.yaml. */
async function codexSkillFiles(contentRoot: string, item: InstallItem, from: CodexSourceKind): Promise<SetFile[]> {
  const name = path.posix.basename(item.target);
  const files: SetFile[] = [textFile(`${item.target}/${OPENAI_YAML_PATH}`, OPENAI_YAML)];
  const skillMd = from === 'skill' ? abs(item.source, 'SKILL.md') : item.source;
  files.push(textFile(`${item.target}/SKILL.md`, codexSkillFromSource(from, name, await readFile(skillMd, 'utf8'), posix(contentRoot, skillMd))));
  if (from === 'skill') {
    for (const rel of await filesUnder(item.source)) {
      if (rel === 'SKILL.md') continue;
      const source = abs(item.source, rel);
      files.push({ path: `${item.target}/${rel}`, source, sha256: await sha256File(source) });
    }
  }
  return files;
}

/** Detects the stack and lists the files of the package's content tree for this project and these agents. */
export async function computeInstallSet(dir: string, contentRoot: string, agents: readonly AgentId[] = ['claude']): Promise<InstallSet> {
  const project = await readProject(dir);
  const pubspec = await readPubspec(dir);
  const stack = detectStack(project.manifest, await loadStackProfiles(contentRoot), pubspec);
  const claudeItems = selectInstall(await loadCatalog(contentRoot), stack);

  const warnings: string[] = [];
  if (stack === null) {
    warnings.push(noStackWarning(project.manifest));
  } else {
    const basic = basicSupportWarning(stack);
    if (basic !== null) warnings.push(basic);
  }

  const items: InstallItem[] = [];
  const files: SetFile[] = [];
  if (agents.includes('claude')) {
    items.push(...claudeItems);
    for (const item of claudeItems) {
      if (item.kind === 'skill') {
        for (const rel of await filesUnder(item.source)) {
          const source = abs(item.source, rel);
          const target = `${item.target}/${rel}`;
          if (rel === 'SKILL.md') {
            const text = installedSkillText(await readFile(source, 'utf8'), posix(contentRoot, source));
            files.push({ path: target, source, sha256: sha256Text(text), text });
          } else files.push({ path: target, source, sha256: await sha256File(source) });
        }
      } else {
        files.push({ path: item.target, source: item.source, sha256: await sha256File(item.source) });
      }
    }
  }
  let agentsMdBody: string | null = null;
  if (agents.includes('codex')) {
    for (const { item, from } of codexItems(claudeItems)) {
      items.push(item);
      files.push(...(await codexSkillFiles(contentRoot, item, from)));
    }
    items.push({ source: '', target: CODEX_RULES_PATH, kind: 'codex-file' });
    files.push(textFile(CODEX_RULES_PATH, codexRulesText(allowPrefixes(stack))));
    const ask = claudeItems.find((i) => i.kind === 'rule' && baseName(i.target) === AGENTS_MD_RULE);
    if (ask !== undefined) {
      const raw = (await readFile(ask.source, 'utf8')).replace(/\r\n/g, '\n');
      agentsMdBody = splitFrontmatter(raw)?.body.replace(/^\n+/, '') ?? raw; // frontmatter is for Claude Code only
    }
  }
  const stackSource = stack === null ? undefined : profileSource(stack.profile);
  if (stackSource !== undefined) files.push({ path: STACK_PATH, source: stackSource, sha256: await sha256File(stackSource) });
  files.sort(byPath);

  return { project, stack, warnings, items, files, stackSource, allow: allowRules(stack), agents: [...agents], agentsMdBody };
}

/** Counts of the summary line per kind. */
export const countKind = (items: readonly InstallItem[], kind: InstallKind): number => items.filter((i) => i.kind === kind).length;

/** The lines of the exclude block for these items, anchored with the repo prefix. */
export function excludeEntries(
  project: Project,
  items: readonly InstallItem[],
  settingsPath: string | null,
  extra: readonly string[] = [],
): string[] | null {
  if (project.git === null) return null;
  const prefix = `/${escapeGitPattern(project.git.prefix)}`;
  return [
    `${prefix}${MAESTROKIT_DIR}/`,
    ...(settingsPath === null ? [] : [`${prefix}${escapeGitPattern(settingsPath)}`]),
    ...items.map((i) => `${prefix}${i.target}${isFolderKind(i.kind) ? '/' : ''}`),
    ...extra.map((p) => `${prefix}${escapeGitPattern(p)}`),
  ];
}
