import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir } from '../helpers/temp.js';
import { HAS_VIBE, readPkg, runVibe, VIBE_ROOT } from './helpers.js';

// AC5: the built vibe CLI installs for Claude Code only and names maestrokit-vibe.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<{ s: ProjectSetup; env: Record<string, string> }> {
  const s = await setupProject('bare');
  const home = await makeTempDir('mk-home-');
  cleanup.push(s.root, home);
  return { s, env: { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root } };
}

describe.skipIf(!HAS_VIBE)('AC5: maestrokit-vibe CLI', () => {
  it('AC5: --version prints the vibe package version', async () => {
    const cwd = await makeTempDir();
    cleanup.push(cwd);
    const pkg = await readPkg(VIBE_ROOT);
    const r = await runVibe(['--version'], cwd);
    expect(r.exitCode).toBe(0);
    expect(r.stdout.trim()).toBe(pkg.version);
  });

  it('AC5: init in a git repo installs .claude/ and the record with the vibe packageVersion', async () => {
    const { s, env } = await project();
    const r = await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, '.claude'))).toBe(true);
    const record = JSON.parse(await readFile(path.join(s.projectDir, '.maestrokit', 'install.json'), 'utf8')) as { packageVersion: string };
    expect(record.packageVersion).toBe((await readPkg(VIBE_ROOT)).version);
  });

  it('AC5: init installs for Claude Code only: no AGENTS.md, .codex, .cursor, .agent', async () => {
    const { s, env } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    const top = await readdir(s.projectDir);
    for (const n of ['AGENTS.md', '.codex', '.cursor', '.agent', '.agents']) expect(top, n).not.toContain(n);
    expect(top).toContain('.claude');
  });

  it('AC5: init output and allow rules name maestrokit-vibe, never plain npx maestrokit', async () => {
    const { s, env } = await project();
    const r = await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(r.stdout + r.stderr).not.toMatch(/npx maestrokit(?!-vibe)/);
    const settings = await readFile(path.join(s.projectDir, '.claude', 'settings.local.json'), 'utf8');
    expect(settings).toContain('npx maestrokit-vibe');
    expect(settings).not.toMatch(/npx maestrokit(?!-vibe)/);
  });

  it('AC5: init installs the shared content (tester agent, mk-ask rule, mk-implement step skill)', async () => {
    const { s, env } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    const c = path.join(s.projectDir, '.claude');
    expect(await exists(path.join(c, 'agents', 'mk-tester.md'))).toBe(true);
    expect(await exists(path.join(c, 'rules', 'mk-ask.md'))).toBe(true);
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'steps', 'mk-implement', 'SKILL.md'))).toBe(true);
  });

  it('AC5: uninstall --yes removes .maestrokit/ and the installed files', async () => {
    const { s, env } = await project();
    expect((await runVibe(['init', '--learn', 'skip'], s.projectDir, env)).exitCode).toBe(0);
    const r = await runVibe(['uninstall', '--yes'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
    expect(await exists(path.join(s.projectDir, '.claude', 'agents', 'mk-tester.md'))).toBe(false);
  });
});
