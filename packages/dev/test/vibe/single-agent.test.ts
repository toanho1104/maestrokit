import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { HAS_VIBE, runDev, runVibe } from './helpers.js';

// AC2: the vibe edition offers claude and codex only (it was Claude-only before the Codex support); the dev edition keeps all four.
let cwd: string;
beforeAll(async () => {
  cwd = await makeTempDir('mk-vibe-agent-');
});
afterAll(async () => {
  await removeDir(cwd);
});

describe('AC2: two-agent edition (maestrokit-vibe)', () => {
  it.skipIf(!HAS_VIBE).each([['init'], ['update']])('AC2: vibe %s --help has an --agent option', async (cmd) => {
    const r = await runVibe([cmd ?? '', '--help'], cwd);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain('Usage: maestrokit-vibe');
    expect(r.stdout).toContain('--agent');
  });

  it.skipIf(!HAS_VIBE).each([
    [['init', '--agent', 'antigravity']],
    [['init', '--agent', 'cursor']],
    [['update', '--agent', 'antigravity']],
    [['update', '--agent', 'cursor']],
  ])('AC2: vibe %j → usage error, exit 2, names --agent and claude, codex', async (args) => {
    const r = await runVibe(args, cwd);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--agent');
    expect(r.stderr).toContain('claude, codex');
  });

  it.skipIf(!HAS_VIBE).each([['init'], ['update']])('F1: vibe %s --help never names antigravity or cursor (init names claude and codex, codex experimental)', async (cmd) => {
    const r = await runVibe([cmd ?? '', '--help'], cwd);
    const out = r.stdout.replace(/\s+/g, ' ');
    expect(out).toMatch(/--agent/);
    if (cmd === 'init') {
      expect(out).toContain('codex');
      expect(out).toMatch(/codex[^.;)]*experimental|experimental[^.;)]*codex/i);
    }
    expect(out).not.toMatch(/antigravity|cursor/i);
  });

  it('F1: the dev edition help still lists all four agents', async () => {
    const r = await runDev(['init', '--help'], cwd);
    const out = r.stdout.replace(/\s+/g, ' ');
    for (const a of ['claude', 'codex', 'antigravity', 'cursor']) expect(out, a).toContain(a);
  });

  it('AC2: maestrokit (several agents) keeps --agent in init and update help', async () => {
    for (const cmd of ['init', 'update']) {
      const r = await runDev([cmd, '--help'], cwd);
      expect(r.stdout, cmd).toContain('--agent');
    }
  });
});
