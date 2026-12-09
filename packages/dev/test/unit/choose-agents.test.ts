import type * as Clack from '@clack/prompts';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestIo } from '../helpers/io.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// Antigravity support — the init agent prompt becomes a multiselect (AC7; codex + antigravity refused).
// @clack/prompts is mocked: a real TTY prompt cannot be driven from a test (TV-04).

const prompts = vi.hoisted(() => ({ select: vi.fn(), multiselect: vi.fn() }));
vi.mock('@clack/prompts', async (importOriginal) => {
  const real = await importOriginal<typeof Clack>();
  return { ...real, select: prompts.select, multiselect: prompts.multiselect };
});

const { chooseAgents } = await import('@maestrokit/core/commands/init.js');
const { AGENT_PAIR_ERROR, CURSOR_PAIR_ERROR } = await import('@maestrokit/core/agents.js');

let tempDir: string | null = null;

afterEach(async () => {
  prompts.select.mockReset();
  prompts.multiselect.mockReset();
  if (tempDir !== null) await removeDir(tempDir);
  tempDir = null;
});

interface MultiselectOptions {
  message: string;
  options: { value: string; label?: string }[];
  required?: boolean;
  initialValues?: string[];
}

describe('chooseAgents — TTY multiselect (AC7)', () => {
  it('AC7: a required multiselect of Claude Code, Codex and Antigravity; codex + antigravity → the pair message on stderr and the question again', async () => {
    prompts.multiselect.mockResolvedValueOnce(['codex', 'antigravity']).mockResolvedValueOnce(['claude', 'antigravity']);
    const t = createTestIo('/project', { stdinTTY: true, stdoutTTY: true });

    const agents = await chooseAgents(t.io, maestrokit);

    expect(agents).toEqual(['claude', 'antigravity']);
    expect(prompts.select).not.toHaveBeenCalled();
    expect(prompts.multiselect).toHaveBeenCalledTimes(2);
    const arg = prompts.multiselect.mock.calls[0]?.[0] as MultiselectOptions;
    expect(arg.required).toBe(true);
    // Changed for Cursor support (AC7): + cursor.
    expect(arg.options.map((o) => o.value).sort()).toEqual(['antigravity', 'claude', 'codex', 'cursor']);
    expect(t.stderr()).toContain(AGENT_PAIR_ERROR);
  });

  it('AC7 (Cursor): cursor + codex → the Cursor pair message on stderr and the question again; claude + cursor accepted', async () => {
    prompts.multiselect.mockResolvedValueOnce(['codex', 'cursor']).mockResolvedValueOnce(['cursor', 'claude']);
    const t = createTestIo('/project', { stdinTTY: true, stdoutTTY: true });

    const agents = await chooseAgents(t.io, maestrokit);

    expect(agents).toEqual(['claude', 'cursor']);
    expect(prompts.multiselect).toHaveBeenCalledTimes(2);
    expect(t.stderr()).toContain(CURSOR_PAIR_ERROR);
  });
});

describe('chooseAgents — signs (agent polish AC3, BR3)', () => {
  it('AC3: a project with a .cursor/ folder → multiselect initial value cursor', async () => {
    tempDir = await makeTempDir();
    await mkdir(path.join(tempDir, '.cursor'));
    prompts.multiselect.mockResolvedValueOnce(['cursor']);
    const t = createTestIo(tempDir, { stdinTTY: true, stdoutTTY: true });

    await chooseAgents(t.io, maestrokit);

    const arg = prompts.multiselect.mock.calls[0]?.[0] as MultiselectOptions;
    expect(arg.initialValues).toEqual(['cursor']);
  });
});
