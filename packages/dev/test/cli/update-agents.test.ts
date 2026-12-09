import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../helpers/run-cli.js';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { exists, makeTempDir, readJson, removeDir, snapshotTree } from '../helpers/temp.js';

// `maestrokit update --agent <agents>` — the built binary: flag values, usage errors, exit codes.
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
const AGENT_FLAG_ERROR = '--agent must be claude, codex, antigravity, cursor or both (comma-separated for several)';

describe('maestrokit update --agent: usage errors (CLI)', () => {
  it.each([['foo'], ['cursor,codex'], ['codex,antigravity'], ['']])(
    '--agent %j → exit 2, the same stderr as init --agent, tree unchanged',
    async (value) => {
      const s = await project();
      const e = await env(s);
      expect((await runCli(['init', '--agent', 'claude'], { cwd: s.projectDir, env: e })).exitCode).toBe(0);
      const before = await snapshotTree(s.root, { skip: noGit });
      const r = await runCli(['update', '--agent', value], { cwd: s.projectDir, env: e });
      const fromInit = await runCli(['init', '--agent', value], { cwd: s.projectDir, env: e });
      expect(r.exitCode).toBe(2);
      expect(r.stdout).toBe('');
      expect(r.stderr).toBe(fromInit.stderr);
      expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
    },
  );

  it('--agent foo names the allowed values on stderr', async () => {
    const s = await project();
    const e = await env(s);
    await runCli(['init', '--agent', 'claude'], { cwd: s.projectDir, env: e });
    const r = await runCli(['update', '--agent', 'foo'], { cwd: s.projectDir, env: e });
    expect(r.stderr).toContain(AGENT_FLAG_ERROR);
    expect(r.stderr).toContain('See maestrokit --help');
  });

  it('update without --agent right after init → exit 0, "Already up to date", no agents line', async () => {
    const s = await project();
    const e = await env(s);
    await runCli(['init', '--agent', 'claude'], { cwd: s.projectDir, env: e });
    const r = await runCli(['update'], { cwd: s.projectDir, env: e });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain('Already up to date');
    expect(r.stdout).not.toContain('agents:');
  });

  it('update --help lists --agent and says .maestrokit/ is kept', async () => {
    const s = await project();
    const r = await runCli(['update', '--help'], { cwd: s.projectDir, env: await env(s) });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain('--agent <agents>');
    expect(r.stdout).toContain('.maestrokit/ is kept');
  });
});

describe('maestrokit update --agent: switching (CLI)', () => {
  it('update --agent cursor after a claude install → exit 0, "agents: claude → cursor", record agents ["cursor"]', async () => {
    const s = await project();
    const e = await env(s);
    await runCli(['init', '--agent', 'claude'], { cwd: s.projectDir, env: e });
    const r = await runCli(['update', '--agent', 'cursor'], { cwd: s.projectDir, env: e });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.replace(/\r\n/g, '\n').split('\n')).toContain('  agents: claude → cursor');
    expect((await readJson<{ agents?: string[] }>(path.join(s.projectDir, '.maestrokit', 'install.json'))).agents).toEqual(['cursor']);
    expect(await exists(path.join(s.projectDir, '.cursor', 'agents', 'mk-tester.md'))).toBe(true);
  });
});

describe('maestrokit init on an installed project', () => {
  it('init twice → exit 1, the hint names maestrokit update --agent', async () => {
    const s = await project();
    const e = await env(s);
    await runCli(['init', '--agent', 'claude'], { cwd: s.projectDir, env: e });
    const r = await runCli(['init', '--agent', 'cursor'], { cwd: s.projectDir, env: e });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('maestrokit is already installed here');
    expect(r.stderr).toContain('To change the agents: maestrokit update --agent <agents>.');
  });
});
