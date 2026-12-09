import path from 'node:path';
import { gitCommitAll, gitInit } from './git.js';
import { copyFixture, editManifest, makeTempDir, writeText, type FixtureName } from './temp.js';

/** Temp project setup without importing src/ (CLI tests use it with the built binary only). */
export interface ProjectSetup {
  /** temp root (remove in afterEach) */
  readonly root: string;
  /** git work tree root */
  readonly repoDir: string;
  /** where init runs (cwd) */
  readonly projectDir: string;
}

export interface SetupOptions {
  /** `false` = no git repo at all */
  readonly git?: boolean;
  /** project folder inside the repo, POSIX (monorepo), default '' = repo root */
  readonly subdir?: string;
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
  /** extra files (project-relative POSIX → text) written before the commit */
  readonly files?: Record<string, string>;
  /** commit everything so `git status` is clean before init (default true) */
  readonly commit?: boolean;
}

export async function setupProject(fixture: FixtureName, options: SetupOptions = {}): Promise<ProjectSetup> {
  const root = await makeTempDir();
  const repoDir = path.join(root, 'repo');
  const projectDir = options.subdir ? path.join(repoDir, ...options.subdir.split('/')) : repoDir;
  await copyFixture(fixture, projectDir);
  if (options.dependencies || options.devDependencies) {
    await editManifest(projectDir, (m) => {
      if (options.dependencies) m.dependencies = { ...m.dependencies, ...options.dependencies };
      if (options.devDependencies) m.devDependencies = { ...m.devDependencies, ...options.devDependencies };
    });
  }
  for (const [rel, text] of Object.entries(options.files ?? {})) {
    await writeText(path.join(projectDir, ...rel.split('/')), text);
  }
  if (options.git !== false) {
    await gitInit(repoDir);
    if (options.commit !== false) await gitCommitAll(repoDir);
  }
  return { root, repoDir, projectDir };
}
