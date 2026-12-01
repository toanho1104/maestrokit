import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { planSettingsRemoval, SETTINGS_PATH } from '../../src/core/claude-settings.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

// Spec 2026-12-01-update-uninstall BR6, plan P4: uninstall takes back only the rules init added.
const TOOL = ['Bash(npx maestrokit:*)', 'Bash(git status:*)'];
const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`;

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function projectWith(settings: string | null): Promise<string> {
  const dir = await makeTempDir('mk-settings-');
  cleanup.push(dir);
  if (settings !== null) {
    await mkdir(path.join(dir, '.claude'), { recursive: true });
    await writeFile(path.join(dir, ...SETTINGS_PATH.split('/')), settings);
  }
  return dir;
}
const record = (created: boolean, added: string[] = TOOL) => ({ path: SETTINGS_PATH, created, added });

describe('planSettingsRemoval (BR6, P4)', () => {
  it('AC8: no settings in the record (null / undefined) → none', async () => {
    const dir = await projectWith(json({ permissions: { allow: TOOL } }));
    expect(await planSettingsRemoval(dir, null)).toEqual({ kind: 'none' });
    expect(await planSettingsRemoval(dir, undefined)).toEqual({ kind: 'none' });
  });

  it('AC8: the file is gone → none', async () => {
    const dir = await projectWith(null);
    expect(await planSettingsRemoval(dir, record(true))).toEqual({ kind: 'none' });
  });

  it('AC8: created by init and only its rules are left → delete', async () => {
    const dir = await projectWith(json({ permissions: { allow: TOOL } }));
    expect(await planSettingsRemoval(dir, record(true))).toEqual({ kind: 'delete' });
  });

  it('AC8: created by init, the user added a rule → write without the tool rules, user rule kept', async () => {
    const dir = await projectWith(json({ permissions: { allow: [...TOOL, 'Bash(make:*)'] } }));
    const plan = await planSettingsRemoval(dir, record(true));
    expect(plan.kind).toBe('write');
    if (plan.kind === 'write') expect(JSON.parse(plan.text)).toEqual({ permissions: { allow: ['Bash(make:*)'] } });
  });

  it('AC8: created by init, the user added another key → write (not delete), the key kept', async () => {
    const dir = await projectWith(json({ permissions: { allow: TOOL }, env: { A: '1' } }));
    const plan = await planSettingsRemoval(dir, record(true));
    expect(plan.kind).toBe('write');
    if (plan.kind === 'write') expect(JSON.parse(plan.text)).toEqual({ permissions: { allow: [] }, env: { A: '1' } });
  });

  it('AC8: the user\'s own file → write back exactly the user\'s text (rules and other keys kept)', async () => {
    const user = { permissions: { allow: ['Bash(make:*)', 'Bash(git status:*)'], deny: ['Bash(rm:*)'] }, env: { A: '1' } };
    const merged = { ...user, permissions: { ...user.permissions, allow: [...user.permissions.allow, 'Bash(npx maestrokit:*)'] } };
    const dir = await projectWith(json(merged));
    const plan = await planSettingsRemoval(dir, record(false, ['Bash(npx maestrokit:*)']));
    expect(plan).toEqual({ kind: 'write', text: json(user) });
  });

  it('AC8: the user\'s own file with only tool rules left → write with an empty allow list, never delete', async () => {
    const dir = await projectWith(json({ permissions: { allow: TOOL } }));
    const plan = await planSettingsRemoval(dir, record(false));
    expect(plan.kind).toBe('write');
    if (plan.kind === 'write') expect(JSON.parse(plan.text)).toEqual({ permissions: { allow: [] } });
  });
});
