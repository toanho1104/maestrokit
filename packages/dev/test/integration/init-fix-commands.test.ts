import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initIn, setupProject, type ProjectSetup } from '../helpers/project.js';
import { exists, readJson, removeDir } from '../helpers/temp.js';
import { uninstallIn } from '../helpers/update.js';

// fix flow (AC7): init installs the two /mk-fix commands by convention; uninstall removes them.

let savedCeiling: string | undefined;
beforeAll(() => {
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = realpathSync(os.tmpdir());
});
afterAll(() => {
  if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
  else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
});

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(): Promise<ProjectSetup> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  return s;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const FIX_COMMANDS = ['.claude/commands/mk-fix.md', '.claude/commands/mk-fix-fast.md'];

describe('init installs the fix flow commands (AC7)', () => {
  it('AC7: RN bare init writes mk-fix.md and mk-fix-fast.md and records them in install.json', async () => {
    const s = await project();
    await initIn(s.projectDir);
    for (const rel of FIX_COMMANDS) expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    const record = await readJson<{ files: Array<{ path: string }> }>(abs(s.projectDir, '.maestrokit/install.json'));
    expect(record.files.map((f) => f.path)).toEqual(expect.arrayContaining(FIX_COMMANDS));
  });

  it('AC7: the init summary counts 7 commands (with /mk-learn-shallow, /mk-learn-deep and /mk-doc)', async () => {
    const s = await project();
    const { out } = await initIn(s.projectDir);
    expect(out.stdout()).toMatch(/\b7 commands\b/);
  });

  it('AC7: uninstall removes both fix commands', async () => {
    const s = await project();
    await initIn(s.projectDir);
    for (const rel of FIX_COMMANDS) expect(await exists(abs(s.projectDir, rel)), `${rel} before uninstall`).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    for (const rel of FIX_COMMANDS) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
  });
});
