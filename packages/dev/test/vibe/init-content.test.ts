import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FIXTURES_DIR } from '../helpers/temp.js';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir } from '../helpers/temp.js';
import { HAS_VIBE, readPkg, runDev, runVibe, VIBE_ROOT } from './helpers.js';

// AC2 (what init installs / uninstall removes) and AC3 (no learn question, no Next line, new Done line).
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
const CLAUDE = ['rules/mk-assistant.md', 'rules/mk-rules.md', 'rules/mk-ask.md', 'agents/mk-developer.md', 'agents/mk-tester.md'].map((f) => `.claude/${f}`);
const STEPS = ['mk-assist', 'mk-notes', 'mk-learn', 'mk-stack-skill', 'mk-design-system', 'mk-knowledge', 'mk-implement', 'mk-test'].map((s) => `.maestrokit/steps/${s}/SKILL.md`);
const DONE = 'Done. Open Claude Code in this folder and say what you want to build.';

describe.skipIf(!HAS_VIBE)('AC2: vibe init installs the chat flow', () => {
  it('AC2: init installs the rules, the two agents and the six step skills', async () => {
    const { s, env } = await project();
    const r = await runVibe(['init'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const f of [...CLAUDE, ...STEPS]) expect(await exists(path.join(s.projectDir, ...f.split('/'))), f).toBe(true);
  });

  it('AC2: nothing from packages/dev/commands is installed (no .claude/commands/mk-*)', async () => {
    const { s, env } = await project();
    await runVibe(['init'], s.projectDir, env);
    const dir = path.join(s.projectDir, '.claude', 'commands');
    const names = (await exists(dir)) ? await readdir(dir) : [];
    expect(names.filter((n) => n.startsWith('mk-'))).toEqual([]);
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'steps', 'mk-plan'))).toBe(false);
  });

  it('AC2: uninstall --yes removes every installed file', async () => {
    const { s, env } = await project();
    expect((await runVibe(['init'], s.projectDir, env)).exitCode).toBe(0);
    const r = await runVibe(['uninstall', '--yes'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const f of [...CLAUDE, ...STEPS]) expect(await exists(path.join(s.projectDir, ...f.split('/'))), f).toBe(false);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
  });
});

describe.skipIf(!HAS_VIBE)('AC3: vibe init asks nothing about learning', () => {
  it('AC3: init without --learn builds the code map and adds the suggested stack skills, each named', async () => {
    const { s, env } = await project();
    const r = await runVibe(['init'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'knowledge', 'code-map'))).toBe(true);
    for (const skill of ['rn-core', 'rn-testing', 'ts-core']) {
      expect(await exists(path.join(s.projectDir, '.claude', 'skills', skill)), skill).toBe(true);
      expect(r.stdout, skill).toContain(skill);
    }
  });

  it('AC3: init prints no `Next: type /…` line and no /mk- command, and ends with the new Done line', async () => {
    const { s, env } = await project();
    const r = await runVibe(['init'], s.projectDir, env);
    expect(r.stdout).not.toMatch(/^Next:/m);
    expect(r.stdout).not.toMatch(/Type `?\//);
    expect(r.stdout).not.toContain('/mk-');
    const last = r.stdout.trim().split('\n').pop();
    expect(last).toBe(DONE);
  });

  it('AC3: the maestrokit edition init output is unchanged (golden, version masked)', async () => {
    const { s, env } = await project();
    const r = await runDev(['init', '--learn', 'skip'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const golden = (await readFile(path.join(FIXTURES_DIR, '..', 'vibe', 'dev-init-output.txt'), 'utf8')).trim();
    const dev = String((await readPkg(path.resolve(VIBE_ROOT, '..', 'dev'))).version);
    expect(r.stdout.replaceAll(dev, '<version>').trim()).toBe(golden);
  });
});
