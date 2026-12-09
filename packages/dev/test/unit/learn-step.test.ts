import type * as Clack from '@clack/prompts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestIo } from '../helpers/io.js';
import { maestrokit } from '../../src/edition.js';

// init learn step (BR3): the `--learn` flag and the TTY prompt "Learn this project now?".
// @clack/prompts is mocked: a real TTY prompt cannot be driven from a test (TV-04).

const CANCEL = Symbol('cancel');
const prompts = vi.hoisted(() => ({ select: vi.fn(), multiselect: vi.fn() }));
vi.mock('@clack/prompts', async (importOriginal) => {
  const real = await importOriginal<typeof Clack>();
  return { ...real, select: prompts.select, multiselect: prompts.multiselect, isCancel: (v: unknown) => v === CANCEL || real.isCancel(v) };
});

const { chooseLearn, parseLearnFlag } = await import('@maestrokit/core/commands/learn-step.js');

afterEach(() => {
  prompts.select.mockReset();
  prompts.multiselect.mockReset();
});

const tty = () => createTestIo('/project', { stdinTTY: true, stdoutTTY: true }).io;
const pipe = () => createTestIo('/project').io;

interface SelectOptions {
  message: string;
  options: { value: string; label?: string; hint?: string }[];
  initialValue?: string;
}
const selectArg = (): SelectOptions => prompts.select.mock.calls[0]?.[0] as SelectOptions;

describe('learn flag and prompt (AC3, BR3)', () => {
  it('AC3: parseLearnFlag → deep, shallow, skip; anything else → null (usage error)', () => {
    expect(['deep', 'shallow', 'skip'].map(parseLearnFlag)).toEqual(['deep', 'shallow', 'skip']);
    expect(['bogus', '', 'Deep '].map(parseLearnFlag)).toEqual([null, null, null]);
  });

  it('AC3: not a TTY → skip, no prompt (even with many source files)', async () => {
    expect(await chooseLearn(pipe(), 500, maestrokit)).toBe('skip');
    expect(prompts.select).not.toHaveBeenCalled();
  });

  it('AC3 (BR3): TTY → one select "Learn this project now?" Deep / Shallow / Skip, each explained; default Shallow at >= 20 source files, else Skip', async () => {
    prompts.select.mockResolvedValue('deep');
    expect(await chooseLearn(tty(), 20, maestrokit)).toBe('deep');
    const arg = selectArg();
    expect(arg.message).toContain('Learn this project now?');
    expect(arg.options.map((o) => o.value)).toEqual(['deep', 'shallow', 'skip']);
    for (const o of arg.options) expect(`${o.label ?? ''} ${o.hint ?? ''}`.trim().length, o.value).toBeGreaterThan(o.value.length + 5);
    expect(arg.initialValue).toBe('shallow');
    prompts.select.mockClear();
    await chooseLearn(tty(), 19, maestrokit);
    expect(selectArg().initialValue).toBe('skip');
  });

  it('AC3 (BR3): Ctrl-C at the prompt → skip (no throw)', async () => {
    prompts.select.mockResolvedValue(CANCEL);
    await expect(chooseLearn(tty(), 40, maestrokit)).resolves.toBe('skip');
  });
});
