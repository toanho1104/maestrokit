import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../helpers/run-cli.js';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir, snapshotTree } from '../helpers/temp.js';

// Cursor support — `init --agent cursor` through the built binary (AC1, AC7). No src/ imports.

const CURSOR_DONE_LINE = 'Done. Type `/mk-feat <description>` in Cursor to start.';
const FLAG_ERROR = '--agent must be claude, codex, antigravity, cursor or both (comma-separated for several)';
const CURSOR_PAIR_ERROR = '--agent cannot combine cursor with codex or antigravity yet (Cursor also reads .agents/skills/)';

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

describe('maestrokit init --agent cursor (CLI)', () => {
  it('AC1: --agent cursor (no TTY) → exit 0, .cursor/skills/mk-feat/SKILL.md and .cursor/agents/mk-tester.md, no .claude/, .codex/ or .agents/, record agents cursor, the Cursor Done line', async () => {
    const s = await project();
    const r = await runCli(['init', '--agent', 'cursor'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, '.cursor', 'skills', 'mk-feat', 'SKILL.md'))).toBe(true);
    expect(await exists(path.join(s.projectDir, '.cursor', 'agents', 'mk-tester.md'))).toBe(true);
    for (const dir of ['.claude', '.codex', '.agents']) expect(await exists(path.join(s.projectDir, dir)), dir).toBe(false);
    expect(await agentsOf(s.projectDir)).toEqual(['cursor']);
    expect(r.stdout.replace(/\r\n/g, '\n').split('\n')).toContain(CURSOR_DONE_LINE);
  });

  it.each([
    ['an unknown value', 'gemini', FLAG_ERROR],
    ['cursor with codex', 'cursor,codex', CURSOR_PAIR_ERROR],
  ])('AC7: --agent %s → exit 2, the message on stderr, nothing written', async (_label, value, message) => {
    const s = await project();
    const before = await snapshotTree(s.root, { skip: noGit });
    const r = await runCli(['init', '--agent', value], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain(message);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
  });
});
