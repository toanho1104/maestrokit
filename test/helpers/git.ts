import path from 'node:path';
import { execa } from 'execa';

// Identity and behaviour are pinned per call so the developer's global git config cannot change results.
const PINNED = [
  '-c', 'user.name=maestrokit-test',
  '-c', 'user.email=test@example.invalid',
  '-c', 'commit.gpgsign=false',
  '-c', 'tag.gpgsign=false',
  '-c', 'init.defaultBranch=main',
  '-c', 'core.autocrlf=false',
];

export async function git(cwd: string, args: readonly string[]): Promise<string> {
  const result = await execa('git', [...PINNED, ...args], { cwd });
  return result.stdout;
}

export async function gitInit(dir: string): Promise<void> {
  await git(dir, ['init', '-q']);
}

export async function gitCommitAll(dir: string, message = 'fixture'): Promise<void> {
  await git(dir, ['add', '-A']);
  await git(dir, ['commit', '-q', '--allow-empty', '-m', message]);
}

/** `git status --porcelain --untracked-files=all` lines (empty array = clean). */
export async function gitStatus(dir: string): Promise<string[]> {
  const out = await git(dir, ['status', '--porcelain', '--untracked-files=all']);
  return out.split('\n').filter((line) => line.trim() !== '');
}

/** Absolute path git uses for `info/exclude` from `cwd` (worktree-aware). */
export async function gitExcludePath(cwd: string): Promise<string> {
  const out = await git(cwd, ['rev-parse', '--git-path', 'info/exclude']);
  return path.resolve(cwd, out.trim());
}

/** True when `dir` is inside any git work tree. */
export async function isInsideGitRepo(dir: string): Promise<boolean> {
  const result = await execa('git', ['rev-parse', '--is-inside-work-tree'], { cwd: dir, reject: false });
  return result.exitCode === 0;
}
