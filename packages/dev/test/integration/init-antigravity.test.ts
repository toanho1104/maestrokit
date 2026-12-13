import { realpathSync } from 'node:fs';
import { appendFile, cp, readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { runInit } from '@maestrokit/core/commands/init.js';
import type { LearnMode } from '@maestrokit/core/commands/learn-step.js';
import { runSkillsAdd } from '@maestrokit/core/commands/skills.js';
import { MaestroError } from '@maestrokit/core/errors.js';
import { InstallRecordSchema } from '@maestrokit/core/schemas/record.js';
import {
  AGENTS_CLOSE, AGENTS_OPEN, agentsBlockBody, ALWAYS_PREFIXES, bodyOf, CLAUDE_DONE_LINE, CODEX_DONE_LINE, count, flowNames, initAgents,
  initAgentsRejects, parsedFrontmatter, sourceDescription, type Agent,
} from '../helpers/codex.js';
import { sourceSkill } from '../helpers/content.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { createTestIo } from '../helpers/io.js';
import { FIXED_NOW, setupProject, testPackageInfo, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { FLUTTER_APP_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { exists, listTree, makeTempDir, readJson, removeDir, REPO_ROOT, type FixtureName } from '../helpers/temp.js';
import { excludeBlock, pkgWith, projectState, uninstallIn, updateIn } from '../helpers/update.js';

// Antigravity support — `init --agent antigravity` and its update / uninstall (BR1–BR7; AC1–AC7).
// Doc facts: research.md (Antigravity). Interfaces: plan.md.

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
const flutterProject = (): Promise<ProjectSetup> =>
  project('no-manifest', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC, 'lib/main.dart': MAIN_DART } });

const ANTIGRAVITY_DONE_LINE = 'Done. Type `/mk-feat <description>` in Antigravity to start.';
const TESTER = '.agents/agents/mk-tester.md';
const MK_RULES_STEP = '.maestrokit/steps/mk-rules.md';
const FLOW_PREFIX = (name: string): string => `Run only when the user types /${name}. `;
const OLD = '0.0.1';
const ORIGINAL_AGENTS = '# Team rules\n\nUse pnpm.\n';

const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');
const lines = (t: string): string[] => t.replace(/\r\n/g, '\n').trimEnd().split('\n');
const dirNames = async (dir: string): Promise<string[]> => {
  if (!(await exists(dir))) return [];
  return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
};
const mkAsk = async (): Promise<string> => (await readFile(path.join(REPO_ROOT, 'rules', 'mk-ask.md'), 'utf8')).replace(/\r\n/g, '\n');

interface AgRecord {
  agents?: string[];
  agentsMd?: { path: string; created: boolean } | null;
  settings?: unknown;
  skills?: string[];
  files: { path: string; sha256: string }[];
  excludeEntries: string[] | null;
}
const readRecord = (dir: string): Promise<AgRecord> => readJson<AgRecord>(abs(dir, '.maestrokit/install.json'));

/** Installed Antigravity text: everything under .agents/, AGENTS.md and the mk-rules step file. */
async function antigravityTextFiles(projectDir: string): Promise<string[]> {
  const out = (await listTree(abs(projectDir, '.agents'))).filter((r) => !r.endsWith('/')).map((r) => `.agents/${r}`);
  for (const rel of ['AGENTS.md', MK_RULES_STEP]) if (await exists(abs(projectDir, rel))) out.push(rel);
  return out;
}

/** runInit in-process, non-TTY, with a learn mode. */
async function initLearn(dir: string, agents: Agent[], learn: LearnMode): Promise<string> {
  const out = createTestIo(dir);
  await runInit({ cwd: dir, io: out.io, signal: new AbortController().signal, pkg: await testPackageInfo(), now: () => FIXED_NOW, agents, learn });
  return out.stdout();
}

/** A copy of the package content with a marker line appended to mk-feat and the tester (an "older" package). */
async function changedContent(marker: string): Promise<string> {
  const root = await makeTempDir('mk-content-');
  cleanup.push(root);
  for (const top of ['commands', 'agents', 'rules', 'shared', 'tech']) await cp(path.join(REPO_ROOT, top), path.join(root, top), { recursive: true });
  await appendFile(path.join(root, 'commands', 'mk-feat.md'), `\n${marker}\n`);
  await appendFile(path.join(root, 'agents', 'tester', 'mk-tester.md'), `\n${marker}\n`);
  return root;
}

describe('init --agent antigravity: flow skills (AC1, BR1)', () => {
  it('AC1: every flow → .agents/skills/<flow>/SKILL.md only; name = folder; description = "Run only when the user types /<flow>. " + source; no .claude/, no .codex/', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['antigravity']);
    const flows = await flowNames();
    expect(await dirNames(abs(s.projectDir, '.agents/skills'))).toEqual(flows);
    for (const flow of flows) {
      expect(await listTree(abs(s.projectDir, `.agents/skills/${flow}`)), flow).toEqual(['SKILL.md']);
      const fm = parsedFrontmatter(await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`));
      expect(fm.name, flow).toBe(flow);
      expect(fm.description, flow).toBe(FLOW_PREFIX(flow) + (await sourceDescription(`commands/${flow}.md`)));
    }
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
    expect(await exists(abs(s.projectDir, '.codex'))).toBe(false);
  });

  it.each([
    ['RN bare', () => project('bare')],
    ['Flutter app', flutterProject],
  ])('AC1: %s → no installed Antigravity text has a .claude/ path, a $mk- command or $ARGUMENTS; mk-feat keeps /mk-fix', async (_label, make) => {
    const s = await make();
    await initAgents(s.projectDir, ['antigravity']);
    const files = await antigravityTextFiles(s.projectDir);
    expect(files).toContain(TESTER);
    expect(files).toContain(MK_RULES_STEP);
    for (const rel of files) {
      const t = await text(s.projectDir, rel);
      expect(t.includes('.claude/'), `${rel} has .claude/`).toBe(false);
      expect(/\$mk-[a-z]/.exec(t)?.[0], `${rel} has a $mk- command`).toBeUndefined();
      expect(t.includes('$ARGUMENTS'), `${rel} has $ARGUMENTS`).toBe(false);
    }
    const feat = bodyOf(await text(s.projectDir, '.agents/skills/mk-feat/SKILL.md'));
    expect(feat).toContain('`/mk-fix`');
  });

  it('AC1: an existing .agents/skills/mk-feat/ → PATH_COLLISION, nothing written', async () => {
    const s = await project('bare', { files: { '.agents/skills/mk-feat/SKILL.md': '# mine\n' } });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const error = await initAgentsRejects(s.projectDir, ['antigravity']);
    expect(error instanceof MaestroError && error.code === 'PATH_COLLISION').toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('init --agent antigravity: tester subagent (AC2, BR2)', () => {
  it('AC2: .agents/agents/mk-tester.md → frontmatter name, description, tools, subagent, mainAgent, model; the tester body', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['antigravity']);
    const t = await text(s.projectDir, TESTER);
    const fm = parsedFrontmatter(t);
    expect(fm).toEqual({
      name: 'mk-tester',
      description: await sourceDescription('agents/tester/mk-tester.md'),
      tools: ['read_file', 'edit_file', 'write_file', 'run_command'],
      subagent: true,
      mainAgent: false,
      model: 'inherit',
    });
    const body = bodyOf(t);
    expect(body).toContain('You are **mk-tester**, the independent tester of a maestrokit `/mk-feat` or `/mk-fix` flow.');
    expect(body).toContain('`.agents/skills/*-testing/`');
    expect(await listTree(abs(s.projectDir, '.agents/agents'))).toEqual(['mk-tester.md']);
  });

  it('AC2: every flow skill starts with the Antigravity block (mk-rules step file, invoke_subagent, mk-tester, ⚠ tester not independent)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['antigravity']);
    // Retargeted: the block is only for the flows that start the tester; mk-doc and the learn flows have none.
    const all = await flowNames();
    for (const flow of all.filter((f) => ['mk-feat', 'mk-fix'].includes(f))) {
      const body = bodyOf(await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`));
      const input = body.indexOf('Input:');
      expect(input, flow).toBeGreaterThan(0);
      const block = body.slice(0, input);
      for (const needle of ['`.maestrokit/steps/mk-rules.md`', 'invoke_subagent', 'mk-tester', '⚠ tester not independent']) {
        expect(block, `${flow}: ${needle}`).toContain(needle);
      }
    }
    // the fast flows keep the rules pointer, with no tester preamble
    for (const flow of all.filter((f) => ['mk-feat-fast', 'mk-fix-fast'].includes(f))) {
      const t = await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`);
      expect(t, `${flow}: pointer`).toContain('mk-rules');
      expect(t, `${flow}: preamble`).not.toContain('⚠ tester not independent');
    }
    for (const flow of all.filter((f) => ['mk-doc', 'mk-learn-deep', 'mk-learn-shallow'].includes(f))) {
      const b = bodyOf(await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`));
      const block = b.slice(0, Math.max(b.indexOf('Input:'), 0));
      for (const needle of ['`.maestrokit/steps/mk-rules.md`', 'invoke_subagent', 'mk-tester', '⚠ tester not independent']) expect(block, `${flow}: ${needle}`).not.toContain(needle);
    }
  });
});

describe('init --agent antigravity: flow rules and AGENTS.md (AC3, BR3)', () => {
  it('AC3: .maestrokit/steps/mk-rules.md (no frontmatter); AGENTS.md created with one mk-ask block; record agentsMd created', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['antigravity']);
    expect((await text(s.projectDir, MK_RULES_STEP)).startsWith('---')).toBe(false);
    const t = await text(s.projectDir, 'AGENTS.md');
    expect(count(t, AGENTS_OPEN)).toBe(1);
    expect(count(t, AGENTS_CLOSE)).toBe(1);
    expect(agentsBlockBody(t)?.trim()).toBe(bodyOf(await mkAsk()).trim());
    expect((await readRecord(s.projectDir)).agentsMd).toEqual({ path: 'AGENTS.md', created: true });
  });

  it('AC3: an existing tracked AGENTS.md → block appended after the user text; uninstall gives it back byte for byte', async () => {
    const s = await project('bare', { files: { 'AGENTS.md': ORIGINAL_AGENTS } });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['antigravity']);
    const installed = await text(s.projectDir, 'AGENTS.md');
    expect(installed.startsWith(ORIGINAL_AGENTS)).toBe(true);
    expect(count(installed, AGENTS_OPEN)).toBe(1);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await text(s.projectDir, 'AGENTS.md')).toBe(ORIGINAL_AGENTS);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC3: AGENTS.md made by init → uninstall deletes it', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['antigravity']);
    expect(await exists(abs(s.projectDir, 'AGENTS.md'))).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await exists(abs(s.projectDir, 'AGENTS.md'))).toBe(false);
  });
});

describe('stack skills on an Antigravity install (AC4, BR4)', () => {
  it('AC4: skills add rn-core → .agents/skills/rn-core/ = the source files (references byte for byte), recorded and excluded; no .claude/', async () => {
    const s = await project('no-manifest');
    await initAgents(s.projectDir, ['antigravity']);
    const out = createTestIo(s.projectDir);
    const code = await runSkillsAdd({ cwd: s.projectDir, io: out.io, signal: new AbortController().signal, pkg: await pkgWith(), names: ['rn-core'], suggested: false });
    expect(code, out.all()).toBe(0);
    const src = await sourceSkill('rn-core');
    const dest = abs(s.projectDir, '.agents/skills/rn-core');
    expect(await listTree(dest)).toEqual([...src.files].sort());
    for (const f of src.files.filter((x) => x !== 'SKILL.md')) {
      expect(await readFile(abs(dest, f), 'utf8'), f).toBe(await readFile(path.join(REPO_ROOT, ...src.dir.split('/'), ...f.split('/')), 'utf8'));
    }
    const fm = parsedFrontmatter(await readFile(abs(dest, 'SKILL.md'), 'utf8'));
    expect(fm.name).toBe('rn-core');
    expect(fm.description).toBe(await sourceDescription(`${src.dir}/SKILL.md`));
    const rec = await readRecord(s.projectDir);
    expect(rec.skills).toEqual(['rn-core']);
    expect(rec.excludeEntries ?? []).toContain('/.agents/skills/rn-core/');
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
  });

  it('AC4: --learn shallow on RN bare → the suggested stack skills land in .agents/skills/', async () => {
    const s = await project('bare');
    await initLearn(s.projectDir, ['antigravity'], 'shallow');
    const dirs = await dirNames(abs(s.projectDir, '.agents/skills'));
    for (const n of ['rn-core', 'rn-testing', 'ts-core']) expect(dirs, n).toContain(n);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
  });
});

describe('init --agent antigravity: permissions (AC5, BR5)', () => {
  it('AC5: one output line names every allow prefix; no settings file written', async () => {
    const s = await project();
    const { out } = await initAgents(s.projectDir, ['antigravity']);
    const allowLines = lines(out.all()).filter((l) => ALWAYS_PREFIXES.every((p) => l.includes(p)));
    expect(allowLines, out.all()).toHaveLength(1);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
    expect(await exists(abs(s.projectDir, '.codex'))).toBe(false);
    expect((await listTree(abs(s.projectDir, '.agents'))).filter((r) => /settings|permission/i.test(r))).toEqual([]);
    expect((await readRecord(s.projectDir)).settings ?? null).toBeNull();
  });
});

describe('record, update, uninstall (AC6, BR6)', () => {
  it('AC6: record agents [antigravity] matches the schema; files and exclude list the skills, the subagent and AGENTS.md; git status clean', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['antigravity']);
    const rec = await readRecord(s.projectDir);
    expect(rec.agents).toEqual(['antigravity']);
    expect(() => InstallRecordSchema.parse(rec)).not.toThrow();
    const paths = rec.files.map((f) => f.path);
    for (const p of ['.agents/skills/mk-feat/SKILL.md', TESTER]) expect(paths, p).toContain(p);
    const entries = rec.excludeEntries ?? [];
    for (const flow of await flowNames()) expect(entries, flow).toContain(`/.agents/skills/${flow}/`);
    expect(entries).toContain(`/${TESTER}`);
    expect(entries).toContain('/AGENTS.md');
    expect(excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8')).filter((l) => l.trim() !== '')).toEqual(entries);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC6: update after a package content change rewrites the flow skill and the subagent; agents kept; no .claude/', async () => {
    const s = await project();
    const marker = 'OLD-PACKAGE-MARKER-7f3a';
    await initAgents(s.projectDir, ['antigravity'], { version: OLD, contentRoot: await changedContent(marker) });
    expect(await text(s.projectDir, '.agents/skills/mk-feat/SKILL.md')).toContain(marker);
    expect(await text(s.projectDir, TESTER)).toContain(marker);
    await updateIn(s.projectDir);
    expect(await text(s.projectDir, '.agents/skills/mk-feat/SKILL.md')).not.toContain(marker);
    expect(await text(s.projectDir, TESTER)).not.toContain(marker);
    expect((await readRecord(s.projectDir)).agents).toEqual(['antigravity']);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
  });

  it('AC6: uninstall → no .agents/, AGENTS.md or .maestrokit/; tree and exclude as before init; git status clean', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['antigravity']);
    await uninstallIn(s.projectDir, { yes: true });
    for (const rel of ['.agents', 'AGENTS.md', '.maestrokit']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC6: uninstall keeps the user\'s own .agents/ skill and subagent', async () => {
    const s = await project('bare', {
      files: { '.agents/skills/my-skill/SKILL.md': '---\nname: my-skill\ndescription: mine\n---\n', '.agents/agents/mine.md': '---\nname: mine\ndescription: mine\n---\n' },
    });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['antigravity']);
    expect(await exists(abs(s.projectDir, TESTER))).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC6: claude + antigravity → init, update, uninstall leaves the tree and the exclude as before init', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['claude', 'antigravity'], { version: OLD });
    expect([...((await readRecord(s.projectDir)).agents ?? [])].sort()).toEqual(['antigravity', 'claude']);
    await updateIn(s.projectDir);
    for (const rel of ['.claude/commands/mk-feat.md', '.agents/skills/mk-feat/SKILL.md', TESTER, 'AGENTS.md']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('init output (AC7, BR7)', () => {
  it('AC7: antigravity → "Antigravity: N skills · 1 subagent", the Antigravity Done line, the learn hint with /mk-learn-shallow; no Claude or Codex lines', async () => {
    const s = await project();
    const { out } = await initAgents(s.projectDir, ['antigravity']);
    const ls = lines(out.stdout());
    expect(ls.map((l) => l.trim())).toContain(`Antigravity: ${(await flowNames()).length} skills · 1 subagent`);
    const done = ls.indexOf(ANTIGRAVITY_DONE_LINE);
    expect(done, out.stdout()).toBeGreaterThanOrEqual(0);
    expect(ls.slice(done + 1).join('\n')).toContain('`/mk-learn-shallow`');
    expect(out.stdout()).not.toContain(CLAUDE_DONE_LINE);
    expect(out.stdout()).not.toContain(CODEX_DONE_LINE);
    expect(out.stdout()).not.toContain('$mk-');
    expect(ls.some((l) => /^\s*(Claude Code|Codex):/.test(l))).toBe(false);
  });

  it('AC7: claude + antigravity, --learn shallow → both Done lines; Next lines name /mk-learn-shallow in Claude Code and in Antigravity', async () => {
    const s = await project();
    const stdout = await initLearn(s.projectDir, ['claude', 'antigravity'], 'shallow');
    const ls = lines(stdout);
    expect(ls).toContain(CLAUDE_DONE_LINE);
    expect(ls).toContain(ANTIGRAVITY_DONE_LINE);
    const next = ls.filter((l) => l.startsWith('Next: type `/mk-learn-shallow`'));
    expect(next.some((l) => l.includes(' in Claude Code ')), stdout).toBe(true);
    expect(next.some((l) => l.includes(' in Antigravity ')), stdout).toBe(true);
    expect(stdout).not.toContain('$mk-');
  });
});
