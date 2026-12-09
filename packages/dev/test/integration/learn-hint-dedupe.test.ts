import { realpathSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { runLearnStep, type LearnMode } from '@maestrokit/core/commands/learn-step.js';
import type { AgentId } from '@maestrokit/core/agents.js';
import { initAgents } from '../helpers/codex.js';
import { createTestIo, type TestIo } from '../helpers/io.js';
import { setupProject, testPackageInfo, type ProjectSetup } from '../helpers/project.js';
import { removeDir } from '../helpers/temp.js';

// Learn hint without repeats (BR1, AC1): the skip hint and the learn-failure line list each distinct command once;
// labels only when the commands differ.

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
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').trimEnd().split('\n');

async function learn(dir: string, agents: readonly AgentId[], mode: LearnMode): Promise<TestIo> {
  const out = createTestIo(dir);
  await runLearnStep({ cwd: dir, io: out.io, signal: new AbortController().signal, pkg: await testPackageInfo(), agents, mode });
  return out;
}

const SHALLOW_ONCE = 'then type `/mk-learn-shallow` to build the knowledge tree.';

describe('skip hint lists each distinct command once (AC1, BR1)', () => {
  it.each<[string, AgentId[], string]>([
    ['claude + cursor share /mk-learn-shallow → once, no label', ['claude', 'cursor'], SHALLOW_ONCE],
    ['claude + antigravity share /mk-learn-shallow → once, no label', ['claude', 'antigravity'], SHALLOW_ONCE],
    [
      'claude + codex differ → both commands with labels',
      ['claude', 'codex'],
      'then type `/mk-learn-shallow` (Claude Code) or `$mk-learn-shallow` (Codex) to build the knowledge tree.',
    ],
    ['one agent (claude) → no label', ['claude'], SHALLOW_ONCE],
  ])('AC1: %s', async (_name, agents, expected) => {
    const s = await project();
    const out = await learn(s.projectDir, agents, 'skip');
    expect(lines(out.stdout())).toEqual(['Later: `npx maestrokit detect` suggests stack skills for this project,', expected]);
  });
});

describe('learn-failure line lists each distinct command once (AC1, BR1)', () => {
  /** An install whose code map cannot be written (its folder is a file), so the learn step fails. */
  async function broken(): Promise<ProjectSetup> {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await rm(abs(s.projectDir, '.maestrokit/knowledge'), { recursive: true, force: true });
    await writeFile(abs(s.projectDir, '.maestrokit/knowledge'), 'not a folder\n');
    return s;
  }
  const failureLine = (out: TestIo): string => {
    const line = lines(out.stderr()).find((l) => l.startsWith('Run maestrokit detect, then type '));
    if (line === undefined) throw new Error(`no failure line in stderr:\n${out.stderr()}`);
    return line;
  };

  it.each<[string, AgentId[], LearnMode, string]>([
    ['claude + cursor + antigravity, shallow → once, no label', ['claude', 'cursor', 'antigravity'], 'shallow', 'Run maestrokit detect, then type `/mk-learn-shallow`'],
    [
      'claude + codex, shallow → both commands with labels',
      ['claude', 'codex'],
      'shallow',
      'Run maestrokit detect, then type `/mk-learn-shallow` (Claude Code) or `$mk-learn-shallow` (Codex)',
    ],
    ['one agent (claude), deep → no label', ['claude'], 'deep', 'Run maestrokit detect, then type `/mk-learn-deep`'],
  ])('AC1: %s', async (_name, agents, mode, expected) => {
    const s = await broken();
    const out = await learn(s.projectDir, agents, mode);
    expect(out.stderr()).toContain('learn step failed:');
    expect(failureLine(out).replace(/\.$/, '')).toBe(expected);
  });
});
