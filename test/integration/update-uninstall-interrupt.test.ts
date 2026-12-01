import { afterEach, describe, expect, it } from 'vitest';
import { main } from '../../src/main.js';
import { createTestIo } from '../helpers/io.js';
import { gitExcludePath } from '../helpers/git.js';
import { setupProject } from '../helpers/project.js';
import { removeDir } from '../helpers/temp.js';
import { initWith, projectState } from '../helpers/update.js';

// Spec 2026-12-01-update-uninstall BR9 + plan "Errors and exit codes": Ctrl-C → rollback, exit 130 (step 5 F1).
const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});

describe('update / uninstall after Ctrl-C (BR9, AC10)', () => {
  it.each([[['update']], [['update', '--force']], [['uninstall', '--yes']]])('AC10: %j with an aborted signal → exit 130, nothing changed', async (args) => {
    const s = await setupProject('bare');
    cleanup.push(s.root);
    await initWith(s.projectDir);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const ac = new AbortController();
    ac.abort();
    const out = createTestIo(s.projectDir);
    const code = await main(args, out.io, ac.signal);
    expect(code).toBe(130);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});
