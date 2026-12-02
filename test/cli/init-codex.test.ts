import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../helpers/run-cli.js';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir, snapshotTree } from '../helpers/temp.js';

// Codex support — `init --agent` through the built binary (BR1, AC1). No src/ imports.

const CODEX_DONE_LINE = 'Done. Type `$mk-feat <description>` to start.';

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(): Promise<ProjectSetup> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  return s;
}
async function env(s: ProjectSetup): Promise<Record<string, string>> {
  const home = await makeTempDir('mk-home-');
  cleanup.push(home);
  return { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
}
const noGit = (rel: string): boolean => rel.split('/').includes('.git');
const lastLine = (t: string): string => t.replace(/\r\n/g, '\n').trimEnd().split('\n').at(-1) ?? '';
const agentsOf = async (dir: string): Promise<string[]> =>
  ((JSON.parse(await readFile(path.join(dir, '.maestrokit', 'install.json'), 'utf8')) as { agents?: string[] }).agents ?? ['claude']);

describe('maestrokit init --agent (CLI, AC1)', () => {
  it('AC1: --agent bad → exit 2, the usage message on stderr, nothing written', async () => {
    const s = await project();
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(['init', '--agent', 'bad'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--agent must be claude, codex or both');
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });

  it('AC1: --agent codex (no TTY) → exit 0, Codex skills, no .claude/, record agents codex, the Codex Done line last', async () => {
    const s = await project();
    const r = await runCli(['init', '--agent', 'codex'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, '.agents', 'skills', 'mk-feat', 'SKILL.md'))).toBe(true);
    expect(await exists(path.join(s.projectDir, '.claude'))).toBe(false);
    expect(await agentsOf(s.projectDir)).toEqual(['codex']);
    expect(lastLine(r.stdout)).toBe(CODEX_DONE_LINE);
  });

  it('AC1: no flag and no TTY → Claude Code only, no question asked', async () => {
    const s = await project();
    const r = await runCli(['init'], { cwd: s.projectDir, env: await env(s), openStdin: true });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.timedOut).toBe(false);
    expect(await agentsOf(s.projectDir)).toEqual(['claude']);
    expect(await exists(path.join(s.projectDir, '.agents'))).toBe(false);
    expect(await exists(path.join(s.projectDir, 'AGENTS.md'))).toBe(false);
  });
});
