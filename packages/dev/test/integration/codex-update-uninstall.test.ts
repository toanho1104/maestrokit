import { realpathSync } from 'node:fs';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { InstallRecordSchema } from '@maestrokit/core/schemas/record.js';
import {
  AGENTS_OPEN, agentsBlockBody, CODEX_RULES_REL, count, initAgents,
} from '../helpers/codex.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { exists, readJson, removeDir, REPO_ROOT, writeText, type FixtureName } from '../helpers/temp.js';
import { addSkills, initWith, projectState, uninstallIn, updateIn } from '../helpers/update.js';

// Codex support — update / uninstall with Codex files (BR1, BR4; AC1 old record, AC4, AC7).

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
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');
const OLD = '0.0.1'; // init at an older version so update really runs
const ORIGINAL_AGENTS = '# Team rules\n\nUse pnpm.\n';

interface CodexRecord { agents?: string[]; [key: string]: unknown }
const readRecord = (dir: string): Promise<CodexRecord> => readJson<CodexRecord>(abs(dir, '.maestrokit/install.json'));
const mkAsk = async (): Promise<string> => (await readFile(path.join(REPO_ROOT, 'rules', 'mk-ask.md'), 'utf8')).replace(/\r\n/g, '\n').trim();

async function addFlowFiles(projectDir: string): Promise<void> {
  await writeText(abs(projectDir, '.maestrokit/knowledge/index.md'), '# index\n');
  await writeText(abs(projectDir, '.maestrokit/specs/2026-01-01-x/requirements.md'), '# req\n');
}

describe('an old record without agents (AC1, BR1)', () => {
  it('AC1: install.json without `agents` is valid and update treats it as Claude Code only', async () => {
    const s = await project();
    await initWith(s.projectDir, { version: OLD });
    const file = abs(s.projectDir, '.maestrokit/install.json');
    const record = await readJson<Record<string, unknown>>(file);
    delete record.agents;
    delete record.agentsMd;
    await writeFile(file, `${JSON.stringify(record, null, 2)}\n`);
    expect(() => InstallRecordSchema.parse(record)).not.toThrow();
    await updateIn(s.projectDir);
    expect(await exists(abs(s.projectDir, '.claude/commands/mk-feat.md'))).toBe(true);
    for (const rel of ['.agents', '.codex', 'AGENTS.md']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
  });
});

describe('AGENTS.md across update and uninstall (AC4, BR4)', () => {
  it('AC4: existing tracked AGENTS.md → block appended after the user text; uninstall restores it byte for byte', async () => {
    const s = await project('bare', { files: { 'AGENTS.md': ORIGINAL_AGENTS } });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['codex']);
    const installed = await text(s.projectDir, 'AGENTS.md');
    expect(installed.startsWith(ORIGINAL_AGENTS)).toBe(true);
    expect(agentsBlockBody(installed)?.trim()).toBe(await mkAsk());
    await uninstallIn(s.projectDir, { yes: true });
    expect(await text(s.projectDir, 'AGENTS.md')).toBe(ORIGINAL_AGENTS);
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC4: update rewrites the block and keeps the text the user added before and after it', async () => {
    const s = await project('bare', { files: { 'AGENTS.md': ORIGINAL_AGENTS } });
    await initAgents(s.projectDir, ['codex'], { version: OLD });
    await appendFile(abs(s.projectDir, 'AGENTS.md'), '\n## Mine\nkeep me\n');
    await updateIn(s.projectDir);
    const t = await text(s.projectDir, 'AGENTS.md');
    expect(t.startsWith(ORIGINAL_AGENTS)).toBe(true);
    expect(t.endsWith('## Mine\nkeep me\n')).toBe(true);
    expect(count(t, AGENTS_OPEN)).toBe(1);
    expect(agentsBlockBody(t)?.trim()).toBe(await mkAsk());
  });
});

describe('update / uninstall round trip (AC7)', () => {
  it('AC7: codex update → agents kept, Codex files refreshed, a user-edited Codex skill is kept; no .claude/', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['codex'], { version: OLD });
    await addSkills(s.projectDir, ['rn-core'], { version: OLD }); // Changed for git-required init: stack skills come after init
    // Changed for step skills out (BR4): mk-plan is a step file now; the user-edited Codex skill is a stack skill.
    const edited = '.agents/skills/rn-core/SKILL.md';
    await writeFile(abs(s.projectDir, edited), 'my own plan\n');
    const feat = await text(s.projectDir, '.agents/skills/mk-feat/SKILL.md');
    const { result } = await updateIn(s.projectDir);
    expect(await text(s.projectDir, edited)).toBe('my own plan\n');
    // Changed for the quiet-kept fix: rn-core ships the same content, so the edit is kept silently (not listed)
    expect(result.kept).toEqual([]);
    expect(await text(s.projectDir, '.agents/skills/mk-feat/SKILL.md')).toBe(feat);
    expect(await exists(abs(s.projectDir, CODEX_RULES_REL))).toBe(true);
    expect((await readRecord(s.projectDir)).agents).toEqual(['codex']);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
  });

  it('AC7: codex uninstall → .agents/, .codex/, created AGENTS.md, .maestrokit/ and the exclude block gone; tree as before init', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['codex']);
    expect(await exists(abs(s.projectDir, CODEX_RULES_REL))).toBe(true);
    await addFlowFiles(s.projectDir);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
    for (const rel of ['.agents', '.codex', 'AGENTS.md', '.maestrokit']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC7: codex uninstall keeps the user\'s own .agents/ skill and .codex/ config', async () => {
    const s = await project('bare', { files: { '.agents/skills/my-skill/SKILL.md': '---\nname: my-skill\ndescription: mine\n---\n', '.codex/config.toml': 'model = "x"\n' } });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['codex']);
    expect(await exists(abs(s.projectDir, '.agents/skills/mk-feat/SKILL.md'))).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await exists(abs(s.projectDir, '.codex/rules'))).toBe(false);
  });

  it('AC7: both → update keeps both trees and agents; git status clean', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude', 'codex'], { version: OLD });
    await updateIn(s.projectDir);
    expect([...((await readRecord(s.projectDir)).agents ?? [])].sort()).toEqual(['claude', 'codex']);
    for (const rel of ['.claude/commands/mk-feat.md', '.agents/skills/mk-feat/SKILL.md', CODEX_RULES_REL, 'AGENTS.md']) {
      expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    }
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC7: both → init, update, uninstall leaves the tree and the exclude as before init', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['claude', 'codex'], { version: OLD });
    await updateIn(s.projectDir);
    expect(await exists(abs(s.projectDir, '.agents/skills/mk-feat/SKILL.md'))).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });
});
