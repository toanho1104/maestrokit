import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { runUpdate, type UpdateSummary } from '@maestrokit/core/commands/update.js';
import type { AgentId } from '@maestrokit/core/agents.js';
import { agentsBlockBody, ALWAYS_PREFIXES, initAgents, type Agent } from '../helpers/codex.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { createTestIo, type TestIo } from '../helpers/io.js';
import { FIXED_NOW, setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { exists, listTree, readJson, removeDir, REPO_ROOT, snapshotTree, writeText, type FixtureName } from '../helpers/temp.js';
import { addSkills, excludeBlock, noGit, pkgWith, projectState, uninstallIn, updateIn } from '../helpers/update.js';

// `update --agent <list>`: switch the installed agents, keep .maestrokit/.
// Interfaces: UpdateOptions.agents, UpdateSummary.agents { from, to }.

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
async function project(fixture: FixtureName = 'bare', options?: SetupOptions): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}

const OLD = '0.0.1';
const SETTINGS = '.claude/settings.local.json';
const ALWAYS_RULES = ALWAYS_PREFIXES.map((p) => `Bash(${p}:*)`);
const USER_RULE = 'Bash(make build:*)';
const ORIGINAL_AGENTS = '# Team rules\n\nUse pnpm.\n';
const CURSOR_ALLOW_LINE = `  Cursor asks before each command: allow these in its Settings (or .cursor/permissions.json terminalAllowlist): ${ALWAYS_PREFIXES.join(', ')}`;

const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');
const mkAsk = async (): Promise<string> => (await readFile(path.join(REPO_ROOT, 'rules', 'mk-ask.md'), 'utf8')).replace(/\r\n/g, '\n').trim();

interface AgentRecord {
  agents?: string[];
  agentsMd?: { path: string; created: boolean } | null;
  settings?: { path: string; created: boolean; added: string[] } | null;
  skills?: string[];
  files: { path: string; sha256: string }[];
  excludeEntries: string[] | null;
}
const readRecord = (dir: string): Promise<AgentRecord> => readJson<AgentRecord>(abs(dir, '.maestrokit/install.json'));

/** runUpdate in-process (non-TTY) with a new agent set. */
async function switchTo(
  dir: string,
  agents: readonly AgentId[],
  o: { force?: boolean; version?: string } = {},
): Promise<{ result: UpdateSummary; out: TestIo }> {
  const out = createTestIo(dir);
  const result = await runUpdate({
    cwd: dir,
    io: out.io,
    signal: new AbortController().signal,
    pkg: await pkgWith(o.version),
    force: o.force ?? false,
    now: () => FIXED_NOW,
    agents: [...agents],
  });
  return { result, out };
}

/** Writes the flow files a developer builds up: a knowledge note, a spec, an edited config, a backlog. */
async function addFlowFiles(dir: string): Promise<void> {
  await writeText(abs(dir, '.maestrokit/knowledge/index.md'), '# index\n\n- auth: login flow\n');
  await writeText(abs(dir, '.maestrokit/knowledge/modules/auth.md'), '# auth\nnote body\n');
  await writeText(abs(dir, '.maestrokit/specs/2026-01-01-login/requirements.md'), '# login\nAC1 x\n');
  await writeText(abs(dir, '.maestrokit/backlog.md'), '- later: dark mode\n');
  const config = await text(dir, '.maestrokit/config.yml');
  await writeFile(abs(dir, '.maestrokit/config.yml'), `${config}# my note\n`);
}
/** .maestrokit/ without the record and steps/ (the only parts update may rewrite). */
const flowState = (dir: string): Promise<Map<string, string>> =>
  snapshotTree(abs(dir, '.maestrokit'), { skip: (rel) => rel === 'install.json' || rel === 'steps' || rel.startsWith('steps/') });

const mkFiles = async (dir: string, sub: string): Promise<string[]> =>
  (await listTree(abs(dir, sub))).filter((r) => r.startsWith('mk-') || r.includes('/mk-'));

/** Fresh install of `agents` in another project of the same fixture: its tree (paths) and exclude block. */
async function freshInstall(agents: readonly Agent[]): Promise<{ tree: string[]; exclude: string[] }> {
  const s = await project();
  await initAgents(s.projectDir, agents);
  const exclude = await readFile(await gitExcludePath(s.projectDir), 'utf8');
  return { tree: await listTree(s.projectDir, { skip: noGit }), exclude: excludeBlock(exclude) };
}

describe('claude → cursor', () => {
  it('Claude Code files gone, Cursor files present, record agents ["cursor"]', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    const { result } = await switchTo(s.projectDir, ['cursor']);
    for (const sub of ['.claude/commands', '.claude/agents', '.claude/rules']) expect(await mkFiles(s.projectDir, sub), sub).toEqual([]);
    expect((await listTree(abs(s.projectDir, '.cursor/skills'))).length).toBeGreaterThan(0);
    for (const rel of ['.cursor/agents/mk-tester.md', '.maestrokit/steps/mk-rules.md']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    expect((await readRecord(s.projectDir)).agents).toEqual(['cursor']);
    expect(result.agents).toEqual({ from: ['claude'], to: ['cursor'] });
  });

  it('the exclude block has the Cursor entries and no .claude/ entry (same block as a fresh cursor install)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await switchTo(s.projectDir, ['cursor']);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    expect(block.filter((l) => l.includes('.claude/'))).toEqual([]);
    expect(block).toEqual((await freshInstall(['cursor'])).exclude);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('the project tree matches a fresh cursor install', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await switchTo(s.projectDir, ['cursor']);
    expect(await listTree(s.projectDir, { skip: noGit })).toEqual((await freshInstall(['cursor'])).tree);
  });

  it('output adds "agents: claude → cursor" and the Cursor allow line', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    const { out } = await switchTo(s.projectDir, ['cursor']);
    const stdout = out.stdout().replace(/\r\n/g, '\n');
    expect(stdout).toMatch(/^ {2}\d+ updated · \d+ added · \d+ removed$/m);
    expect(stdout.split('\n')).toContain('  agents: claude → cursor');
    expect(out.all().split('\n')).toContain(CURSOR_ALLOW_LINE);
  });
});

describe('edited files of a dropped agent', () => {
  const EDITED = '.claude/commands/mk-feat.md';

  it('an edited Claude Code file is kept and listed; the rest of .claude/ maestrokit files go', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await writeFile(abs(s.projectDir, EDITED), 'my own feat\n');
    const { result, out } = await switchTo(s.projectDir, ['cursor']);
    expect(await text(s.projectDir, EDITED)).toBe('my own feat\n');
    expect(result.kept).toEqual([EDITED]);
    expect(out.stdout()).toContain(`kept (you changed it): ${EDITED}`);
    expect(await mkFiles(s.projectDir, '.claude/commands')).toEqual(['mk-feat.md']);
    expect(await exists(abs(s.projectDir, '.claude/agents/mk-tester.md'))).toBe(false);
  });

  it('--force with the switch removes the edited file too', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await writeFile(abs(s.projectDir, EDITED), 'my own feat\n');
    const { result } = await switchTo(s.projectDir, ['cursor'], { force: true });
    expect(await exists(abs(s.projectDir, EDITED))).toBe(false);
    expect(result.removed).toContain(EDITED);
    expect(result.kept).toEqual([]);
  });

  it('a later update --force removes the kept file', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await writeFile(abs(s.projectDir, EDITED), 'my own feat\n');
    await switchTo(s.projectDir, ['cursor']);
    await updateIn(s.projectDir, { force: true });
    expect(await exists(abs(s.projectDir, EDITED))).toBe(false);
    expect((await readRecord(s.projectDir)).files.map((f) => f.path)).not.toContain(EDITED);
  });
});

describe('.maestrokit/ is kept', () => {
  it.each<[Agent[], Agent[]]>([
    [['claude'], ['cursor']],
    [['claude'], ['codex']],
    [['claude'], ['claude', 'cursor']],
    [['cursor'], ['claude']],
    [['codex'], ['antigravity']],
  ])('%j → %j keeps the knowledge note, the spec, the edited config.yml and the backlog byte for byte', async (from, to) => {
    const s = await project();
    await initAgents(s.projectDir, from);
    await addFlowFiles(s.projectDir);
    const before = await flowState(s.projectDir);
    await switchTo(s.projectDir, to);
    expect(await flowState(s.projectDir)).toEqual(before);
  });
});

describe('stack skills follow the new set', () => {
  it('claude with rn-core → claude,cursor adds .cursor/skills/rn-core/ and keeps .claude/skills/rn-core/', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await addSkills(s.projectDir, ['rn-core']);
    await switchTo(s.projectDir, ['claude', 'cursor']);
    expect(await exists(abs(s.projectDir, '.cursor/skills/rn-core/SKILL.md'))).toBe(true);
    expect(await exists(abs(s.projectDir, '.claude/skills/rn-core/SKILL.md'))).toBe(true);
    expect((await readRecord(s.projectDir)).skills).toEqual(['rn-core']);
  });

  it('claude with rn-core → codex moves the stack skill to .agents/skills/rn-core/', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await addSkills(s.projectDir, ['rn-core']);
    await switchTo(s.projectDir, ['codex']);
    expect(await exists(abs(s.projectDir, '.agents/skills/rn-core/SKILL.md'))).toBe(true);
    expect(await exists(abs(s.projectDir, '.claude/skills/rn-core'))).toBe(false);
    expect((await readRecord(s.projectDir)).skills).toEqual(['rn-core']);
  });
});

describe('AGENTS.md follows the new set', () => {
  it('claude → codex creates AGENTS.md with the block; recorded as created', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    await switchTo(s.projectDir, ['codex']);
    expect(agentsBlockBody(await text(s.projectDir, 'AGENTS.md'))?.trim()).toBe(await mkAsk());
    expect((await readRecord(s.projectDir)).agentsMd).toEqual({ path: 'AGENTS.md', created: true });
  });

  it('codex → claude deletes the AGENTS.md maestrokit created, and .agents/ and .codex/', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['codex']);
    await switchTo(s.projectDir, ['claude']);
    for (const rel of ['AGENTS.md', '.agents', '.codex']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
    expect((await readRecord(s.projectDir)).agentsMd ?? null).toBeNull();
    expect(await exists(abs(s.projectDir, '.claude/commands/mk-feat.md'))).toBe(true);
  });

  it('codex → claude on the user\'s AGENTS.md removes only the block; the text is back byte for byte', async () => {
    const s = await project('bare', { files: { 'AGENTS.md': ORIGINAL_AGENTS } });
    await initAgents(s.projectDir, ['codex']);
    await switchTo(s.projectDir, ['claude']);
    expect(await text(s.projectDir, 'AGENTS.md')).toBe(ORIGINAL_AGENTS);
  });

  it('claude → codex → claude on the user\'s AGENTS.md leaves it as before', async () => {
    const s = await project('bare', { files: { 'AGENTS.md': ORIGINAL_AGENTS } });
    await initAgents(s.projectDir, ['claude']);
    await switchTo(s.projectDir, ['codex']);
    expect(agentsBlockBody(await text(s.projectDir, 'AGENTS.md'))).not.toBeNull();
    await switchTo(s.projectDir, ['claude']);
    expect(await text(s.projectDir, 'AGENTS.md')).toBe(ORIGINAL_AGENTS);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('codex → cursor keeps one AGENTS.md block (Cursor also reads it)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['codex']);
    await switchTo(s.projectDir, ['cursor']);
    expect(agentsBlockBody(await text(s.projectDir, 'AGENTS.md'))?.trim()).toBe(await mkAsk());
    expect(await exists(abs(s.projectDir, '.codex'))).toBe(false);
  });
});

describe('Claude Code allow rules follow the new set', () => {
  it('claude,cursor → cursor removes maestrokit\'s rules and keeps the user\'s rule', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude', 'cursor']);
    const settings = await readJson<{ permissions: { allow: string[] } }>(abs(s.projectDir, SETTINGS));
    settings.permissions.allow.push(USER_RULE);
    await writeFile(abs(s.projectDir, SETTINGS), `${JSON.stringify(settings, null, 2)}\n`);
    await switchTo(s.projectDir, ['cursor']);
    const after = await readJson<{ permissions: { allow: string[] } }>(abs(s.projectDir, SETTINGS));
    expect(after.permissions.allow).toEqual([USER_RULE]);
    expect((await readRecord(s.projectDir)).settings ?? null).toBeNull();
  });

  it('claude,cursor → cursor deletes the settings file init created and the empty .claude/', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude', 'cursor']);
    await switchTo(s.projectDir, ['cursor']);
    expect(await exists(abs(s.projectDir, SETTINGS))).toBe(false);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('a settings file the user had before keeps its own content when Claude Code is dropped', async () => {
    const own = `${JSON.stringify({ permissions: { allow: [USER_RULE] }, model: 'x' }, null, 2)}\n`;
    const s = await project('bare', { files: { [SETTINGS]: own } });
    await initAgents(s.projectDir, ['claude']);
    await switchTo(s.projectDir, ['cursor']);
    expect(JSON.parse(await text(s.projectDir, SETTINGS))).toEqual(JSON.parse(own));
  });

  it('cursor → claude,cursor adds the rules (settings file created, recorded)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    await switchTo(s.projectDir, ['claude', 'cursor']);
    const after = await readJson<{ permissions: { allow: string[] } }>(abs(s.projectDir, SETTINGS));
    expect(after.permissions.allow).toEqual(expect.arrayContaining(ALWAYS_RULES));
    const record = await readRecord(s.projectDir);
    expect(record.settings).toMatchObject({ path: SETTINGS, created: true });
    expect([...(record.settings?.added ?? [])].sort()).toEqual([...ALWAYS_RULES].sort());
    expect(excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8')).some((l) => l.endsWith(SETTINGS))).toBe(true);
  });
});

describe('same set as recorded', () => {
  it.each([['0.0.1'], [undefined]])('init at %s, update --agent claude → same output and files as a plain update', async (version) => {
    const a = await project();
    const b = await project();
    for (const s of [a, b]) await initAgents(s.projectDir, ['claude'], version === undefined ? {} : { version });
    const plain = await updateIn(a.projectDir);
    const same = await switchTo(b.projectDir, ['claude']);
    expect(same.out.stdout()).toBe(plain.out.stdout());
    expect(same.out.stdout()).not.toContain('agents:');
    expect(same.result.upToDate).toBe(plain.result.upToDate);
    expect(await listTree(b.projectDir, { skip: noGit })).toEqual(await listTree(a.projectDir, { skip: noGit }));
    expect(same.result.agents).toEqual({ from: ['claude'], to: ['claude'] });
  });

  it('no agents option → the recorded set, record unchanged', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor'], { version: OLD });
    const { result } = await updateIn(s.projectDir);
    expect((await readRecord(s.projectDir)).agents).toEqual(['cursor']);
    expect(result.agents).toEqual({ from: ['cursor'], to: ['cursor'] });
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
  });
});

describe('round trip', () => {
  it('claude → cursor → claude,codex → claude, knowledge kept at each step; uninstall → the tree before init', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['claude']);
    await addFlowFiles(s.projectDir);
    const flow = await flowState(s.projectDir);
    for (const to of [['cursor'], ['claude', 'codex'], ['claude']] as AgentId[][]) {
      await switchTo(s.projectDir, to);
      expect(await flowState(s.projectDir), to.join(',')).toEqual(flow);
      expect((await readRecord(s.projectDir)).agents, to.join(',')).toEqual(to);
    }
    expect(await listTree(s.projectDir, { skip: (r) => noGit(r) || r.startsWith('.maestrokit') })).toEqual(
      (await freshInstall(['claude'])).tree.filter((r) => !r.startsWith('.maestrokit')),
    );
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });
});
