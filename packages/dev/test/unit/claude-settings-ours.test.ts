import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { flowGuardHooks, planSettings, planSettingsRemoval, SETTINGS_PATH } from '@maestrokit/core/claude-settings.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

// A hook command is ours only in the exact shape `node "${CLAUDE_PROJECT_DIR}/.maestrokit/hooks/<name>.mjs" <mode>` (init merge, update, uninstall).
const SCRIPT = '.maestrokit/hooks/flow-guard.mjs';
const HOOKS = flowGuardHooks(SCRIPT);
const RULES = ['Bash(npx maestrokit-vibe:*)'];
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

const USER_COMMANDS = [
  'node "${CLAUDE_PROJECT_DIR}/.maestrokit/hooks/my-check.mjs" --strict --x',
  'bash .maestrokit/hooks/mine.sh',
  'node .maestrokit/hooks/flow-guard.mjs edit',
  'node "${CLAUDE_PROJECT_DIR}/.maestrokit/hooks/sub/dir.mjs" stop',
  'node "${CLAUDE_PROJECT_DIR}/.maestrokit/hooks/flow-guard.mjs" stop && echo done',
];
const RENAMED = 'node "${CLAUDE_PROJECT_DIR}/.maestrokit/hooks/old-guard.mjs" stop';

type Hooks = Record<string, { matcher?: string; hooks: { type: string; command: string }[] }[]>;
const commandsOf = (hooks: Hooks | undefined, event: string): string[] => (hooks?.[event] ?? []).flatMap((e) => e.hooks.map((h) => h.command));
const all = (hooks: Hooks | undefined): string[] => Object.keys(hooks ?? {}).flatMap((ev) => commandsOf(hooks, ev));
const isOurShape = (c: string): boolean => /^node "\$\{CLAUDE_PROJECT_DIR\}\/\.maestrokit\/hooks\/[^/"]+\.mjs" \w+$/.test(c);

async function projectWith(hooks: Hooks): Promise<string> {
  const dir = await makeTempDir('mk-ours-');
  cleanup.push(dir);
  await mkdir(path.join(dir, '.claude'), { recursive: true });
  await writeFile(path.join(dir, ...SETTINGS_PATH.split('/')), `${JSON.stringify({ model: 'opus', hooks }, null, 2)}\n`);
  return dir;
}
const userStop = (commands: readonly string[]): Hooks => ({ Stop: commands.map((command) => ({ hooks: [{ type: 'command', command }] })) });

async function merged(dir: string): Promise<{ hooks: Hooks; model: string; text: string }> {
  const plan = await planSettings(dir, RULES, HOOKS);
  if (plan.kind !== 'write') throw new Error(`plan ${plan.kind}`);
  return { ...(JSON.parse(plan.text) as { hooks: Hooks; model: string }), text: plan.text };
}

describe('AC2: init merge keeps user hooks that only look like ours', () => {
  it.each(USER_COMMANDS)('AC2: %s is kept and our three entries are added', async (command) => {
    const dir = await projectWith(userStop([command]));
    const { hooks, model } = await merged(dir);
    expect(commandsOf(hooks, 'Stop')).toContain(command);
    expect(all(hooks).filter(isOurShape)).toHaveLength(3);
    expect(model).toBe('opus');
  });

  it('AC2: every lookalike at once survives the merge and a second merge changes nothing', async () => {
    const dir = await projectWith(userStop(USER_COMMANDS));
    const first = await merged(dir);
    for (const c of USER_COMMANDS) expect(all(first.hooks), c).toContain(c);
    await writeFile(path.join(dir, ...SETTINGS_PATH.split('/')), first.text);
    expect((await planSettings(dir, RULES, HOOKS)).kind).not.toBe('write');
  });
});

describe('AC2: our own shape is still added once, replaced and removed', () => {
  it('AC2: a fresh file gets exactly our three commands', async () => {
    const dir = await makeTempDir('mk-ours-');
    cleanup.push(dir); // plan.path is relative to the project (.claude/settings.local.json), never a path to remove
    const plan = await planSettings(dir, RULES, HOOKS);
    if (plan.kind !== 'write') throw new Error('expected write');
    const hooks = (JSON.parse(plan.text) as { hooks: Hooks }).hooks;
    expect(all(hooks).sort()).toEqual(HOOKS.map((h) => h.command).sort());
  });

  it('AC2: a renamed script of our shape is replaced, not duplicated', async () => {
    const dir = await projectWith(userStop([RENAMED, 'node scripts/mine.mjs']));
    const { hooks } = await merged(dir);
    expect(all(hooks)).not.toContain(RENAMED);
    expect(all(hooks).filter(isOurShape)).toHaveLength(3);
    expect(commandsOf(hooks, 'Stop')).toContain('node scripts/mine.mjs');
  });

  it('AC2: uninstall removes our commands (renamed one too) and keeps every lookalike', async () => {
    const dir = await projectWith(userStop([...USER_COMMANDS, RENAMED]));
    const { text } = await merged(dir);
    await writeFile(path.join(dir, ...SETTINGS_PATH.split('/')), text);
    const plan = await planSettingsRemoval(dir, { path: SETTINGS_PATH, created: false, added: RULES });
    if (plan.kind !== 'write') throw new Error(`removal ${plan.kind}`);
    const after = (JSON.parse(plan.text) as { hooks: Hooks }).hooks;
    expect(all(after).filter(isOurShape)).toEqual([]);
    for (const c of USER_COMMANDS) expect(all(after), c).toContain(c);
  });
});
