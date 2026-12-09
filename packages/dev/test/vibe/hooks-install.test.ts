import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir, sha256Hex } from '../helpers/temp.js';
import { git } from '../helpers/git.js';
import { HAS_VIBE, readPkg, runDev, runVibe, VIBE_ROOT } from './helpers.js';
import { flowProject } from './flow-tools-helpers.js';
import { readFileSync } from 'node:fs';

// AC1 + AC2: the built vibe CLI installs, updates and removes the hook script and its settings entries; the dev edition writes none.
// AC7: the mk-assist skill names the step states the guard reads.
const SCRIPT_REL = '.maestrokit/hooks/flow-guard.mjs';
const SETTINGS_REL = '.claude/settings.local.json';
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function project(files: Record<string, string> = {}): Promise<{ s: ProjectSetup; env: Record<string, string>; settings: string }> {
  const s = await setupProject('bare', { files });
  const home = await makeTempDir('mk-home-');
  cleanup.push(s.root, home);
  return { s, env: { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root }, settings: path.join(s.projectDir, ...SETTINGS_REL.split('/')) };
}

interface Entry {
  matcher?: string;
  hooks: { type: string; command: string }[];
}
type Settings = { permissions?: { allow?: string[] }; hooks?: Record<string, Entry[]>; [k: string]: unknown };
const readSettings = async (file: string): Promise<Settings> => JSON.parse(await readFile(file, 'utf8')) as Settings;
const commands = (st: Settings, event: string): string[] => (st.hooks?.[event] ?? []).flatMap((e) => e.hooks.map((h) => h.command));
const ours = (cmd: string): boolean => cmd.includes('.maestrokit/hooks/flow-guard.mjs');
const ourCommands = (st: Settings): string[] => Object.keys(st.hooks ?? {}).flatMap((ev) => commands(st, ev).filter(ours));

const USER_HOOK = { type: 'command', command: 'node scripts/my-own-hook.mjs' };
const SEEDED = {
  permissions: { allow: ['Bash(my-tool:*)'] },
  model: 'opus',
  hooks: { Stop: [{ hooks: [USER_HOOK] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node scripts/bash-guard.mjs' }] }] },
};
const seed = (): Record<string, string> => ({ [SETTINGS_REL]: `${JSON.stringify(SEEDED, null, 2)}\n` });

describe.skipIf(!HAS_VIBE)('AC1: vibe init installs the guard script and the hook entries', () => {
  it('AC1: init writes .maestrokit/hooks/flow-guard.mjs and records it in install.json', async () => {
    const { s, env } = await project();
    const r = await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const file = path.join(s.projectDir, ...SCRIPT_REL.split('/'));
    expect(await exists(file)).toBe(true);
    const record = JSON.parse(await readFile(path.join(s.projectDir, '.maestrokit', 'install.json'), 'utf8')) as { files: { path: string; sha256: string }[] };
    const row = record.files.find((f) => f.path === SCRIPT_REL);
    expect(row?.sha256).toBe(sha256Hex(await readFile(file)));
  });

  it('AC1: settings.local.json holds the three entries: PreToolUse (matcher) → edit, Stop → stop, UserPromptSubmit → prompt', async () => {
    const { s, env, settings } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    const st = await readSettings(settings);
    const pre = st.hooks?.PreToolUse ?? [];
    expect(pre).toHaveLength(1);
    expect(pre[0]?.matcher).toBe('Edit|Write|MultiEdit|NotebookEdit');
    for (const [event, mode] of [['PreToolUse', 'edit'], ['Stop', 'stop'], ['UserPromptSubmit', 'prompt']] as const) {
      const cmds = commands(st, event).filter(ours);
      expect(cmds, event).toHaveLength(1);
      expect(cmds[0], event).toBe(`node "\${CLAUDE_PROJECT_DIR}/.maestrokit/hooks/flow-guard.mjs" ${mode}`);
    }
    expect((st.hooks?.Stop ?? [])[0]?.hooks[0]?.type).toBe('command');
  });

  it('AC1: the allow rules are still written next to the hooks', async () => {
    const { s, env, settings } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect((await readSettings(settings)).permissions?.allow).toContain('Bash(npx maestrokit-vibe:*)');
  });

  it('AC1: existing keys, allow rules and the user hooks are kept, ours are added next to them', async () => {
    const { s, env, settings } = await project(seed());
    const r = await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const st = await readSettings(settings);
    expect(st.model).toBe('opus');
    expect(st.permissions?.allow).toContain('Bash(my-tool:*)');
    expect(st.permissions?.allow).toContain('Bash(npx maestrokit-vibe:*)');
    expect(commands(st, 'Stop')).toContain(USER_HOOK.command);
    expect(commands(st, 'PreToolUse')).toContain('node scripts/bash-guard.mjs');
    expect(ourCommands(st)).toHaveLength(3);
  });

  it('AC1: a second init changes nothing (no duplicate entries)', async () => {
    const { s, env, settings } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    const first = await readFile(settings, 'utf8');
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(ourCommands(await readSettings(settings))).toHaveLength(3);
    expect(await readFile(settings, 'utf8')).toBe(first);
  });

  it('AC1: maestrokit (dev) writes no hooks and no script', async () => {
    const { s, env, settings } = await project();
    const r = await runDev(['init', '--learn', 'skip'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const st = await readSettings(settings);
    expect(st.hooks).toBeUndefined();
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'hooks'))).toBe(false);
    expect(await readFile(path.join(s.projectDir, '.maestrokit', 'install.json'), 'utf8')).not.toContain('flow-guard');
  });
});

describe.skipIf(!HAS_VIBE)('AC2: update and uninstall', () => {
  it('AC2: update restores a removed entry of ours and keeps the user hooks, without duplicates', async () => {
    const { s, env, settings } = await project(seed());
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    const st = await readSettings(settings);
    delete st.hooks?.UserPromptSubmit;
    st.hooks!.Stop = (st.hooks!.Stop ?? []).filter((e) => !e.hooks.some((h) => ours(h.command)));
    await writeFile(settings, `${JSON.stringify(st, null, 2)}\n`);
    const r = await runVibe(['update'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const after = await readSettings(settings);
    expect(ourCommands(after)).toHaveLength(3);
    expect(commands(after, 'Stop')).toContain(USER_HOOK.command);
    expect(commands(after, 'Stop').filter(ours)).toHaveLength(1);
  });

  it('AC2: update restores a deleted script', async () => {
    const { s, env } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    const file = path.join(s.projectDir, ...SCRIPT_REL.split('/'));
    const before = await readFile(file);
    await rm(file);
    const r = await runVibe(['update'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await readFile(file)).toEqual(before);
  });

  it('AC2: a second update is a no-op: settings and script stay byte-identical', async () => {
    const { s, env, settings } = await project(seed());
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    await runVibe(['update'], s.projectDir, env);
    const file = path.join(s.projectDir, ...SCRIPT_REL.split('/'));
    const [a, b] = [await readFile(settings, 'utf8'), await readFile(file)];
    const r = await runVibe(['update'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await readFile(settings, 'utf8')).toBe(a);
    expect(await readFile(file)).toEqual(b);
  });

  it('AC2: uninstall removes the script and only our entries; the user hooks, rules and keys stay', async () => {
    const { s, env, settings } = await project(seed());
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(ourCommands(await readSettings(settings)), 'init wrote our entries').toHaveLength(3);
    const r = await runVibe(['uninstall', '--yes'], s.projectDir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, ...SCRIPT_REL.split('/')))).toBe(false);
    const st = await readSettings(settings);
    expect(ourCommands(st)).toEqual([]);
    expect(commands(st, 'Stop')).toEqual([USER_HOOK.command]);
    expect(commands(st, 'PreToolUse')).toEqual(['node scripts/bash-guard.mjs']);
    expect(st.hooks?.UserPromptSubmit ?? []).toEqual([]);
    expect(st.model).toBe('opus');
    expect(st.permissions?.allow).toEqual(['Bash(my-tool:*)']);
  });

  it('AC2: uninstall deletes a settings file that init created and nothing else is in', async () => {
    const { s, env, settings } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(await exists(settings)).toBe(true);
    expect(ourCommands(await readSettings(settings)), 'init wrote our entries').toHaveLength(3);
    await runVibe(['uninstall', '--yes'], s.projectDir, env);
    expect(await exists(settings)).toBe(false);
  });

  it('AC2: uninstall leaves a pre-existing settings file in place, with no hooks key left of ours', async () => {
    const { s, env, settings } = await project({ [SETTINGS_REL]: `${JSON.stringify({ permissions: { allow: ['Bash(my-tool:*)'] } }, null, 2)}\n` });
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(ourCommands(await readSettings(settings)), 'init wrote our entries').toHaveLength(3);
    await runVibe(['uninstall', '--yes'], s.projectDir, env);
    const st = await readSettings(settings);
    expect(st.permissions?.allow).toEqual(['Bash(my-tool:*)']);
    expect(JSON.stringify(st)).not.toContain('flow-guard');
  });

  it('AC2: the settings file stays out of git status after init (still private)', async () => {
    const { s, env } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    expect(await git(s.projectDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
  });
});

describe.skipIf(!HAS_VIBE)('AC1: the script ships in the package', () => {
  it('AC1: vibe package.json files lists hooks/ and the script exists in the package', async () => {
    const pkg = await readPkg(VIBE_ROOT);
    expect(pkg.files as string[]).toContain('hooks/');
    expect(await exists(path.join(VIBE_ROOT, 'hooks', 'flow-guard.mjs'))).toBe(true);
  });
});

describe('AC7: mk-assist names the step states', () => {
  const text = (): string => readFileSync(path.join(VIBE_ROOT, 'shared', 'mk-assist', 'SKILL.md'), 'utf8');
  it.skipIf(!HAS_VIBE)('AC7: mk-assist lists in-progress, done, waiting, blocked and paused', () => {
    const t = text();
    for (const state of ['in-progress', 'done', 'waiting', 'blocked', 'paused']) expect(t, state).toContain(`\`${state}\``);
  });

  it.skipIf(!HAS_VIBE)('AC7: the installed mk-assist step skill carries the states', async () => {
    const { s, env } = await project();
    await runVibe(['init', '--learn', 'skip'], s.projectDir, env);
    const t = await readFile(path.join(s.projectDir, '.maestrokit', 'steps', 'mk-assist', 'SKILL.md'), 'utf8');
    for (const state of ['in-progress', 'waiting', 'blocked', 'paused']) expect(t, state).toContain(state);
  });

  it.skipIf(!HAS_VIBE)('AC7: close-check still passes on a step table that uses the states', async () => {
    const p = await flowProject();
    await p.write(
      `.maestrokit/specs/2026-12-09-demo/status.md`,
      ['# demo', `Base: ${p.base}`, 'Started: 2020-01-01T00:00:00Z', 'Notes: none — test', '', '| Step | Who | State |', '|---|---|---|', '| C1 tests | tester | done |', '| C2 code | developer | in-progress |', '| C3 verify | tester | waiting |', '| C4 fix | developer | paused |', '| C5 close | main | blocked |', ''].join('\n'),
    );
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });
});


// Only our exact command shape counts as ours: lookalike user hooks survive init, update and uninstall.
const LOOKALIKES = [
  'node "${CLAUDE_PROJECT_DIR}/.maestrokit/hooks/my-check.mjs" --strict --x',
  'bash .maestrokit/hooks/mine.sh',
  'node .maestrokit/hooks/flow-guard.mjs edit',
];
const seedLookalikes = (): Record<string, string> => ({
  [SETTINGS_REL]: `${JSON.stringify({ hooks: { Stop: LOOKALIKES.map((command) => ({ hooks: [{ type: 'command', command }] })) } }, null, 2)}\n`,
});
const isOurShape = (c: string): boolean => /^node "\$\{CLAUDE_PROJECT_DIR\}\/\.maestrokit\/hooks\/[^/"]+\.mjs" \w+$/.test(c);

describe.skipIf(!HAS_VIBE)('AC2: lookalike user hooks are kept', () => {
  it('AC2: init, a second update and uninstall keep every lookalike; ours are added once and removed', async () => {
    const { s, env, settings } = await project(seedLookalikes());
    expect((await runVibe(['init', '--learn', 'skip'], s.projectDir, env)).exitCode).toBe(0);
    let st = await readSettings(settings);
    const allCommands = (x: Settings): string[] => Object.keys(x.hooks ?? {}).flatMap((ev) => commands(x, ev));
    for (const c of LOOKALIKES) expect(allCommands(st), `init ${c}`).toContain(c);
    expect(allCommands(st).filter(isOurShape)).toHaveLength(3);
    expect((await runVibe(['update'], s.projectDir, env)).exitCode).toBe(0);
    st = await readSettings(settings);
    for (const c of LOOKALIKES) expect(allCommands(st), `update ${c}`).toContain(c);
    expect(allCommands(st).filter(isOurShape)).toHaveLength(3);
    expect((await runVibe(['uninstall', '--yes'], s.projectDir, env)).exitCode).toBe(0);
    st = await readSettings(settings);
    for (const c of LOOKALIKES) expect(allCommands(st), `uninstall ${c}`).toContain(c);
    expect(allCommands(st).filter(isOurShape)).toEqual([]);
  });
});
