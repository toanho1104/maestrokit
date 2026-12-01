import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { loadCatalog } from './catalog.js';
import { allowRules } from './claude-settings.js';
import { escapeGitPattern } from './git-exclude.js';
import { sha256File } from './hash.js';
import { readProject, readPubspec, type Project } from './project.js';
import type { ProjectManifest } from './schemas/manifest.js';
import { selectInstall, type InstallItem } from './select.js';
import { detectStack, loadStackProfiles, profileSource, type DetectedStack } from './stack.js';

export const MAESTROKIT_DIR = '.maestrokit';
export const RECORD_PATH = `${MAESTROKIT_DIR}/install.json`;
export const CONFIG_PATH = `${MAESTROKIT_DIR}/config.yml`;
export const STACK_PATH = `${MAESTROKIT_DIR}/stack.yaml`;
export const NO_GIT_WARNING = 'not a git repository — files are not hidden from git';

/** `1 skill`, `2 skills` (init BR8). */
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

/** One file the package installs: project-relative target, absolute source, sha256 of the source. */
export interface SetFile {
  readonly path: string;
  readonly source: string;
  readonly sha256: string;
}

/** What `init` would install in `dir` now (spec update-uninstall P1). */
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
}

const byPath = <T extends { path: string }>(a: T, b: T): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Why no stack was found; any pubspec.yaml already gives a stack (spec dart-plugin-basic BR1). */
function noStackWarning(manifest: ProjectManifest | null): string {
  const tail = 'installed without stack skills';
  if (manifest !== null) return `no React Native or Expo project found in package.json — ${tail}`;
  return `no package.json or pubspec.yaml here — ${tail}`;
}

/** Kinds with basic support only (D243, spec dart-plugin-basic BR4). */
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

/** Detects the stack and lists the files of the package's content tree for this project. */
export async function computeInstallSet(dir: string, contentRoot: string): Promise<InstallSet> {
  const project = await readProject(dir);
  const pubspec = await readPubspec(dir);
  const stack = detectStack(project.manifest, await loadStackProfiles(contentRoot), pubspec);
  const items = selectInstall(await loadCatalog(contentRoot), stack);

  const warnings: string[] = [];
  if (stack === null) {
    warnings.push(noStackWarning(project.manifest));
  } else {
    const basic = basicSupportWarning(stack);
    if (basic !== null) warnings.push(basic);
  }

  const files: SetFile[] = [];
  for (const item of items) {
    if (item.kind === 'skill') {
      for (const rel of await filesUnder(item.source)) {
        const source = abs(item.source, rel);
        files.push({ path: `${item.target}/${rel}`, source, sha256: await sha256File(source) });
      }
    } else {
      files.push({ path: item.target, source: item.source, sha256: await sha256File(item.source) });
    }
  }
  const stackSource = stack === null ? undefined : profileSource(stack.profile);
  if (stackSource !== undefined) files.push({ path: STACK_PATH, source: stackSource, sha256: await sha256File(stackSource) });
  files.sort(byPath);

  return { project, stack, warnings, items, files, stackSource, allow: allowRules(stack) };
}

/** The lines of the exclude block for these items, anchored with the repo prefix (init BR6). */
export function excludeEntries(project: Project, items: readonly InstallItem[], settingsPath: string): string[] | null {
  if (project.git === null) return null;
  const prefix = `/${escapeGitPattern(project.git.prefix)}`;
  return [
    `${prefix}${MAESTROKIT_DIR}/`,
    `${prefix}${escapeGitPattern(settingsPath)}`,
    ...items.map((i) => `${prefix}${i.target}${i.kind === 'skill' ? '/' : ''}`),
  ];
}
