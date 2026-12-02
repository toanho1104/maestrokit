import { execa } from 'execa';

const GIT_TIMEOUT_MS = 30_000;

/**
 * HEAD sha when the project folder has no changes: no modified, staged or untracked (not ignored) file
 * under `cwd`, `.maestrokit/` excluded. Not a repository, no commit yet, no git or any git error → null.
 */
export async function cleanHead(cwd: string): Promise<string | null> {
  const status = await execa('git', ['status', '--porcelain', '--untracked-files=normal', '--', '.', ':(exclude).maestrokit'], {
    cwd,
    reject: false,
    timeout: GIT_TIMEOUT_MS,
  });
  if (status.failed || status.exitCode !== 0 || status.stdout.trim() !== '') return null;
  const head = await execa('git', ['rev-parse', '--verify', 'HEAD'], { cwd, reject: false, timeout: GIT_TIMEOUT_MS });
  if (head.failed || head.exitCode !== 0) return null;
  const sha = head.stdout.trim();
  return /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
}
