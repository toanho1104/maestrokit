import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { HAS_VIBE, runDev, runVibe } from './helpers.js';

// AC2: an edition with one agent has no --agent option and never asks which agent.
let cwd: string;
beforeAll(async () => {
  cwd = await makeTempDir('mk-vibe-agent-');
});
afterAll(async () => {
  await removeDir(cwd);
});

describe('AC2: single-agent edition (maestrokit-vibe)', () => {
  it.skipIf(!HAS_VIBE).each([['init'], ['update']])('AC2: vibe %s --help has no --agent option', async (cmd) => {
    const r = await runVibe([cmd ?? '', '--help'], cwd);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain('Usage: maestrokit-vibe');
    expect(r.stdout).not.toContain('--agent');
  });

  it.skipIf(!HAS_VIBE).each([
    [['init', '--agent', 'claude']],
    [['update', '--agent', 'claude']],
  ])('AC2: vibe %j → usage error, exit 2, names --agent', async (args) => {
    const r = await runVibe(args, cwd);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--agent');
  });

  it('AC2: maestrokit (several agents) keeps --agent in init and update help', async () => {
    for (const cmd of ['init', 'update']) {
      const r = await runDev([cmd, '--help'], cwd);
      expect(r.stdout, cmd).toContain('--agent');
    }
  });
});
