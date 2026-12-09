import type * as FsPromises from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import os from 'node:os';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { runUpdate } from '@maestrokit/core/commands/update.js';
import type { AgentId } from '@maestrokit/core/agents.js';
import { MaestroError } from '@maestrokit/core/errors.js';
import { initAgents, type Agent } from '../helpers/codex.js';
import { gitExcludePath } from '../helpers/git.js';
import { createTestIo } from '../helpers/io.js';
import { FIXED_NOW, setupProject } from '../helpers/project.js';
import { removeDir } from '../helpers/temp.js';
import { pkgWith, projectState } from '../helpers/update.js';

// `update --agent`: a failure or Ctrl-C in the middle of a switch restores every file, AGENTS.md, settings and the
// exclude block. A write cannot be made to fail by real means, so the first fs write/move/delete whose
// path has the armed segment either fails once (mode 'fail') or aborts the run's signal and goes on (mode 'abort').
type FaultMode = 'fail' | 'abort';
const fault: { segment: string | null; mode: FaultMode; abort: (() => void) | null } = vi.hoisted(() => ({ segment: null, mode: 'fail', abort: null }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  const hits = (args: readonly unknown[]): boolean => {
    const seg = fault.segment;
    return seg !== null && args.some((a) => (typeof a === 'string' || a instanceof URL) && String(a).split(/[\\/]/).includes(seg));
  };
  const wrap = <K extends 'writeFile' | 'copyFile' | 'cp' | 'rename' | 'rm' | 'rmdir' | 'unlink' | 'link' | 'symlink' | 'appendFile'>(name: K) =>
    (async (...args: unknown[]) => {
      if (hits(args)) {
        fault.segment = null;
        if (fault.mode === 'fail') throw Object.assign(new Error(`EIO: injected ${name} failure`), { code: 'EIO' });
        fault.abort?.();
      }
      return (real[name] as (...a: unknown[]) => Promise<unknown>)(...args);
    }) as (typeof real)[K];
  return {
    ...real,
    writeFile: wrap('writeFile'),
    copyFile: wrap('copyFile'),
    cp: wrap('cp'),
    rename: wrap('rename'),
    rm: wrap('rm'),
    rmdir: wrap('rmdir'),
    unlink: wrap('unlink'),
    link: wrap('link'),
    symlink: wrap('symlink'),
    appendFile: wrap('appendFile'),
  };
});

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
  fault.segment = null;
  fault.mode = 'fail';
  fault.abort = null;
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});

const isCode = (code: string) => (e: unknown): boolean => e instanceof MaestroError && e.code === code;

/** Installs `from`, arms the fault, switches to `to`; returns the error and whether the tree is as before. */
async function failedSwitch(from: Agent[], to: AgentId[], segment: string, mode: 'fail' | 'abort'): Promise<{ error: unknown; same: boolean }> {
  const s = await setupProject('bare', { files: { 'AGENTS.md': '# Team rules\n' } });
  cleanup.push(s.root);
  await initAgents(s.projectDir, from);
  const excludePath = await gitExcludePath(s.projectDir);
  const before = await projectState(s.root, excludePath);
  const ac = new AbortController();
  fault.segment = segment;
  fault.mode = mode;
  fault.abort = () => ac.abort();
  let error: unknown = null;
  try {
    await runUpdate({ cwd: s.projectDir, io: createTestIo(s.projectDir).io, signal: ac.signal, pkg: await pkgWith(), force: false, now: () => FIXED_NOW, agents: to });
  } catch (e) {
    error = e;
  }
  fault.segment = null;
  const after = await projectState(s.root, excludePath);
  return { error, same: JSON.stringify([...after.tree]) === JSON.stringify([...before.tree]) && after.exclude === before.exclude };
}

describe('a switch is all or nothing', () => {
  it.each<[string, Agent[], AgentId[], string]>([
    ['a Cursor file written for claude → cursor', ['claude'], ['cursor'], '.cursor'],
    ['the install record during claude → codex', ['claude'], ['codex'], 'install.json'],
    ['the settings file while dropping Claude Code', ['claude', 'cursor'], ['cursor'], 'settings.local.json'],
    ['AGENTS.md while dropping Codex', ['codex'], ['claude'], 'AGENTS.md'],
  ])('a write failure on %s → WRITE_FAILED, the tree and the exclude as before', async (_label, from, to, segment) => {
    const { error, same } = await failedSwitch(from, to, segment, 'fail');
    expect(error).toSatisfy(isCode('WRITE_FAILED'));
    expect(same).toBe(true);
  });

  it.each<[string, Agent[], AgentId[], string]>([
    ['claude → cursor', ['claude'], ['cursor'], '.cursor'],
    ['codex → claude', ['codex'], ['claude'], '.claude'],
  ])('Ctrl-C in the middle of %s → INTERRUPTED, the tree and the exclude as before', async (_label, from, to, segment) => {
    const { error, same } = await failedSwitch(from, to, segment, 'abort');
    expect(error).toSatisfy(isCode('INTERRUPTED'));
    expect(same).toBe(true);
  });
});
