import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path of this package (`packages/dev`): the folder that holds `src/`, `test/` and the shipped content. */
export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The nearest folder at or above `from` whose package.json declares `workspaces`. */
export function findWorkspaceRoot(from: string): string | undefined {
  let dir = path.resolve(from);
  for (;;) {
    const manifest = path.join(dir, 'package.json');
    if (existsSync(manifest)) {
      try {
        const json = JSON.parse(readFileSync(manifest, 'utf8')) as { workspaces?: unknown };
        if (json.workspaces !== undefined) return dir;
      } catch {
        // an unreadable manifest is not the workspace root: keep walking up
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

const found = findWorkspaceRoot(PACKAGE_ROOT);
/** True when a workspace manifest was found above this package. */
export const HAS_WORKSPACE_ROOT = found !== undefined;
/**
 * Absolute path of the repository root (the npm workspace root). Repo-level files (`.github/`, `.changeset/`,
 * `scripts/`, and in the private repo `docs/`, `.claude/`, `CLAUDE.md`) are read from here, never from the package.
 * Without a workspace manifest it falls back to two folders above the package, so that tests fail on their
 * assertions instead of on an import.
 */
export const WORKSPACE_ROOT = found ?? path.resolve(PACKAGE_ROOT, '..', '..');

/** Absolute path of a repo-level file, from a POSIX path relative to the repository root. */
export const repoPath = (rel: string): string => path.join(WORKSPACE_ROOT, ...rel.split('/'));
/** Absolute path of a package file, from a POSIX path relative to `packages/dev`. */
export const packagePath = (rel: string): string => path.join(PACKAGE_ROOT, ...rel.split('/'));
/**
 * True when a repo-level file is present. The public copy leaves the private files out (`docs/`, `.claude/`,
 * `CLAUDE.md`, `scripts/sync-public.mjs`), so assertions on them use `skipIf(!hasRootFile(rel))`.
 */
export const hasRootFile = (rel: string): boolean => existsSync(repoPath(rel));

/** First path segments (or whole paths) that live at the repository root, not in the package. */
const ROOT_LEVEL: readonly string[] = [
  'docs',
  '.claude',
  '.github',
  '.changeset',
  'CLAUDE.md',
  '.gitignore',
  'package-lock.json',
  'node_modules',
  'packages',
];
const ROOT_LEVEL_FILES: readonly string[] = ['scripts/sync-public.mjs'];
/** True when a POSIX relative path names a repo-level file (see `ROOT_LEVEL`); everything else belongs to the package. */
export const isRootLevel = (rel: string): boolean =>
  ROOT_LEVEL.includes(rel.split('/')[0] ?? '') || ROOT_LEVEL_FILES.includes(rel);
/**
 * Absolute path of a file named the way the tests always named it (POSIX, relative to the old single root):
 * repo-level paths (`docs/…`, `.claude/…`, `CLAUDE.md`, `.github/…`, `.changeset/…`, `.gitignore`,
 * `scripts/sync-public.mjs`, the root lock and `node_modules`) resolve at the repository root, package paths
 * (`commands/…`, `shared/…`, `src/…`, `README.md`, `package.json`, …) in `packages/dev`.
 */
export const fileAt = (rel: string): string => (isRootLevel(rel) ? repoPath(rel) : packagePath(rel));

/**
 * Absolute path of a changeset file by name (`stack-no-skill.md`). A pending changeset lives in `.changeset/`; the
 * release moves it to `.changeset/pre/`. Returns the folder where it exists, else the pending path (which does not
 * exist, so the caller's existence check fails: a missing changeset is still caught).
 */
export function changesetPath(name: string): string {
  const pending = repoPath(`.changeset/${name}`);
  const released = repoPath(`.changeset/pre/${name}`);
  return !existsSync(pending) && existsSync(released) ? released : pending;
}
