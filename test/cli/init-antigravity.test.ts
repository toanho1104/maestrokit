import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../helpers/run-cli.js';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir, snapshotTree } from '../helpers/temp.js';

// Antigravity support — `init --agent` through the built binary (AC1, AC7). No src/ imports.

const ANTIGRAVITY_DONE_LINE = 'Done. Type `/mk-feat <description>` in Antigravity to start.';
// Changed for Cursor support (AC7): the usage message lists cursor.
const FLAG_ERROR = '--agent must be claude, codex, antigravity, cursor or both (comma-separated for several)';
const PAIR_ERROR = '--agent cannot combine codex and antigravity yet (both use .agents/skills/)';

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
const agentsOf = async (dir: string): Promise<string[]> =>
  ((JSON.parse(await readFile(path.join(dir, '.maestrokit', 'install.json'), 'utf8')) as { agents?: string[] }).agents ?? ['claude']);

describe('maestrokit init --agent antigravity (CLI)', () => {
  it('AC1: --agent antigravity (no TTY) → exit 0, .agents/skills/mk-feat/SKILL.md and .agents/agents/mk-tester.md, no .claude/ or .codex/, record agents antigravity, the Antigravity Done line', async () => {
    const s = await project();
    const r = await runCli(['init', '--agent', 'antigravity'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, '.agents', 'skills', 'mk-feat', 'SKILL.md'))).toBe(true);
    expect(await exists(path.join(s.projectDir, '.agents', 'agents', 'mk-tester.md'))).toBe(true);
    expect(await exists(path.join(s.projectDir, '.claude'))).toBe(false);
    expect(await exists(path.join(s.projectDir, '.codex'))).toBe(false);
    expect(await agentsOf(s.projectDir)).toEqual(['antigravity']);
    expect(r.stdout.replace(/\r\n/g, '\n').split('\n')).toContain(ANTIGRAVITY_DONE_LINE);
  });

  it.each([
    ['an unknown value', 'gemini', FLAG_ERROR],
    ['codex with antigravity', 'codex,antigravity', PAIR_ERROR],
  ])('AC7: --agent %s → exit 2, the message on stderr, nothing written', async (_label, value, message) => {
    const s = await project();
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(['init', '--agent', value], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain(message);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });
});
