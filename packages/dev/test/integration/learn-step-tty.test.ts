import type * as Clack from '@clack/prompts';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestIo } from '../helpers/io.js';
import { FIXED_NOW, setupProject, testPackageInfo } from '../helpers/project.js';
import { readJson, removeDir } from '../helpers/temp.js';

// learn step in a terminal (AC4, BR4): the suggested skills are offered in a multiselect, all checked;
// only the picked ones are installed. @clack/prompts is mocked: a real TTY prompt cannot be driven from a test (TV-04).

const prompts = vi.hoisted(() => ({ select: vi.fn(), multiselect: vi.fn() }));
vi.mock('@clack/prompts', async (importOriginal) => {
  const real = await importOriginal<typeof Clack>();
  return { ...real, select: prompts.select, multiselect: prompts.multiselect };
});

const { runInit } = await import('@maestrokit/core/commands/init.js');

const cleanup: string[] = [];
afterEach(async () => {
  prompts.select.mockReset();
  prompts.multiselect.mockReset();
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});

interface MultiOptions {
  options: { value: string }[];
  initialValues?: string[];
}

describe('learn step in a TTY (AC4, BR4)', () => {
  it('AC4: TTY, --learn shallow → multiselect of the suggestions, all checked; only the picked skill is installed and recorded', async () => {
    const s = await setupProject('bare');
    cleanup.push(s.root);
    prompts.multiselect.mockResolvedValue(['rn-core']);
    const out = createTestIo(s.projectDir, { stdinTTY: true, stdoutTTY: true });
    await runInit({
      cwd: s.projectDir,
      io: out.io,
      signal: new AbortController().signal,
      pkg: await testPackageInfo(),
      now: () => FIXED_NOW,
      agents: ['claude'],
      learn: 'shallow',
    });
    expect(prompts.multiselect).toHaveBeenCalledTimes(1);
    const arg = prompts.multiselect.mock.calls[0]?.[0] as MultiOptions;
    const offered = arg.options.map((o) => o.value);
    for (const n of ['ts-core', 'rn-core', 'rn-testing']) expect(offered, n).toContain(n);
    expect([...(arg.initialValues ?? [])].sort()).toEqual([...offered].sort());
    expect((await readdir(path.join(s.projectDir, '.claude', 'skills'))).sort()).toEqual(['rn-core']);
    expect((await readJson<{ skills?: string[] }>(path.join(s.projectDir, '.maestrokit', 'install.json'))).skills).toEqual(['rn-core']);
  });
});
