import { realpathSync } from 'node:fs';
import { appendFile, copyFile, cp, readdir, readFile } from 'node:fs/promises';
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
import { readmePart } from '../helpers/readme.js';
import { FIXED_NOW, setupProject, testPackageInfo, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { FLUTTER_APP_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { exists, listTree, makeTempDir, readJson, removeDir, REPO_ROOT, type FixtureName } from '../helpers/temp.js';
import { addSkills, excludeBlock, pkgWith, projectState, uninstallIn, updateIn } from '../helpers/update.js';

// Cursor support — `init --agent cursor` and its update / uninstall (BR1–BR7; AC1–AC7).
// Doc facts: the research file (Cursor section). Interfaces: plan.md.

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

const CURSOR_DONE_LINE = 'Done. Type `/mk-feat <description>` in Cursor to start.';
const TESTER = '.cursor/agents/mk-tester.md';
const MK_RULES_STEP = '.maestrokit/steps/mk-rules.md';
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

interface CursorRecord {
  agents?: string[];
  agentsMd?: { path: string; created: boolean } | null;
  settings?: unknown;
  skills?: string[];
  files: { path: string; sha256: string }[];
  excludeEntries: string[] | null;
}
const readRecord = (dir: string): Promise<CursorRecord> => readJson<CursorRecord>(abs(dir, '.maestrokit/install.json'));

/** Installed Cursor text: everything under .cursor/, AGENTS.md and the mk-rules step file. */
async function cursorTextFiles(projectDir: string): Promise<string[]> {
  const out = (await listTree(abs(projectDir, '.cursor'))).filter((r) => !r.endsWith('/')).map((r) => `.cursor/${r}`);
  for (const rel of ['AGENTS.md', MK_RULES_STEP]) if (await exists(abs(projectDir, rel))) out.push(rel);
  return out;
}

/** runInit in-process, non-TTY, with a learn mode. */
async function initLearn(dir: string, agents: Agent[], learn: LearnMode): Promise<string> {
  const out = createTestIo(dir);
  await runInit({ cwd: dir, io: out.io, signal: new AbortController().signal, pkg: await testPackageInfo(), now: () => FIXED_NOW, agents, learn });
  return out.stdout();
}

/** A copy of the package content; a marker line appended to mk-feat and the tester (an "older" package); optional extra commands. */
async function changedContent(marker: string, extraCommands: readonly string[] = []): Promise<string> {
  const root = await makeTempDir('mk-content-');
  cleanup.push(root);
  for (const top of ['commands', 'agents', 'rules', 'shared', 'tech']) await cp(path.join(REPO_ROOT, top), path.join(root, top), { recursive: true });
  await appendFile(path.join(root, 'commands', 'mk-feat.md'), `\n${marker}\n`);
  await appendFile(path.join(root, 'agents', 'tester', 'mk-tester.md'), `\n${marker}\n`);
  for (const name of extraCommands) await copyFile(path.join(REPO_ROOT, 'commands', 'mk-feat.md'), path.join(root, 'commands', `${name}.md`));
  return root;
}

async function addStackSkill(dir: string, name: string): Promise<void> {
  const out = createTestIo(dir);
  const code = await runSkillsAdd({ cwd: dir, io: out.io, signal: new AbortController().signal, pkg: await pkgWith(), names: [name], suggested: false });
  expect(code, out.all()).toBe(0);
}

describe('init --agent cursor: flow skills (AC1, BR1)', () => {
  it('AC1: every flow → .cursor/skills/<flow>/SKILL.md only; name = folder; source description; disable-model-invocation: true; no .claude/, .codex/ or .agents/', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    const flows = await flowNames();
    expect(await dirNames(abs(s.projectDir, '.cursor/skills'))).toEqual(flows);
    for (const flow of flows) {
      expect(await listTree(abs(s.projectDir, `.cursor/skills/${flow}`)), flow).toEqual(['SKILL.md']);
      const fm = parsedFrontmatter(await text(s.projectDir, `.cursor/skills/${flow}/SKILL.md`));
      expect(fm, flow).toEqual({
        name: flow,
        description: await sourceDescription(`commands/${flow}.md`),
        'disable-model-invocation': true,
      });
    }
    for (const rel of ['.claude', '.codex', '.agents']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
  });

  it.each([
    ['RN bare', () => project('bare')],
    ['Flutter app', flutterProject],
  ])('AC1: %s → no installed Cursor text has a .claude/ path, a $mk- command or $ARGUMENTS; mk-feat keeps /mk-fix', async (_label, make) => {
    const s = await make();
    await initAgents(s.projectDir, ['cursor']);
    const files = await cursorTextFiles(s.projectDir);
    expect(files).toContain(TESTER);
    expect(files).toContain(MK_RULES_STEP);
    for (const rel of files) {
      const t = await text(s.projectDir, rel);
      expect(t.includes('.claude/'), `${rel} has .claude/`).toBe(false);
      expect(/\$mk-[a-z]/.exec(t)?.[0], `${rel} has a $mk- command`).toBeUndefined();
      expect(t.includes('$ARGUMENTS'), `${rel} has $ARGUMENTS`).toBe(false);
    }
    const feat = bodyOf(await text(s.projectDir, '.cursor/skills/mk-feat/SKILL.md'));
    expect(feat).toContain('`/mk-fix`');
  });

  it('AC1: an existing .cursor/skills/mk-feat/ → PATH_COLLISION, nothing written', async () => {
    const s = await project('bare', { files: { '.cursor/skills/mk-feat/SKILL.md': '# mine\n' } });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const error = await initAgentsRejects(s.projectDir, ['cursor']);
    expect(error instanceof MaestroError && error.code === 'PATH_COLLISION').toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('init --agent cursor: tester subagent (AC2, BR2)', () => {
  it('AC2: .cursor/agents/mk-tester.md → frontmatter exactly name, description, model: inherit; the tester body', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    const t = await text(s.projectDir, TESTER);
    expect(parsedFrontmatter(t)).toEqual({
      name: 'mk-tester',
      description: await sourceDescription('agents/tester/mk-tester.md'),
      model: 'inherit',
    });
    const body = bodyOf(t);
    expect(body).toContain('You are **mk-tester**, the independent tester of a maestrokit `/mk-feat` or `/mk-fix` flow.');
    expect(body).toContain('`.cursor/skills/*-testing/`');
    expect(await listTree(abs(s.projectDir, '.cursor/agents'))).toEqual(['mk-tester.md']);
  });

  it('AC2: every flow skill starts with the Cursor block (mk-rules step file, mk-tester subagent, ⚠ tester not independent)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    // Retargeted: the block is only for the flows that start the tester; mk-doc and the learn flows have none.
    const all = await flowNames();
    for (const flow of all.filter((f) => ['mk-feat', 'mk-fix'].includes(f))) {
      const body = bodyOf(await text(s.projectDir, `.cursor/skills/${flow}/SKILL.md`));
      const input = body.indexOf('Input:');
      expect(input, flow).toBeGreaterThan(0);
      const block = body.slice(0, input);
      for (const needle of ['`.maestrokit/steps/mk-rules.md`', 'mk-tester', 'subagent', '⚠ tester not independent']) {
        expect(block, `${flow}: ${needle}`).toContain(needle);
      }
    }
    // the fast flows keep the rules pointer, with no tester preamble
    for (const flow of all.filter((f) => ['mk-feat-fast', 'mk-fix-fast'].includes(f))) {
      const t = await text(s.projectDir, `.cursor/skills/${flow}/SKILL.md`);
      expect(t, `${flow}: pointer`).toContain('mk-rules');
      expect(t, `${flow}: preamble`).not.toContain('⚠ tester not independent');
    }
    for (const flow of all.filter((f) => ['mk-doc', 'mk-learn-deep', 'mk-learn-shallow'].includes(f))) {
      const b = bodyOf(await text(s.projectDir, `.cursor/skills/${flow}/SKILL.md`));
      const block = b.slice(0, Math.max(b.indexOf('Input:'), 0));
      for (const needle of ['`.maestrokit/steps/mk-rules.md`', 'mk-tester', 'subagent', '⚠ tester not independent']) expect(block, `${flow}: ${needle}`).not.toContain(needle);
    }
  });
});

describe('init --agent cursor: flow rules and AGENTS.md (AC3, BR3)', () => {
  it('AC3: .maestrokit/steps/mk-rules.md (no frontmatter); AGENTS.md created with one mk-ask block; record agentsMd created', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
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
    await initAgents(s.projectDir, ['cursor']);
    const installed = await text(s.projectDir, 'AGENTS.md');
    expect(installed.startsWith(ORIGINAL_AGENTS)).toBe(true);
    expect(count(installed, AGENTS_OPEN)).toBe(1);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await text(s.projectDir, 'AGENTS.md')).toBe(ORIGINAL_AGENTS);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC3: AGENTS.md made by init → uninstall deletes it', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    expect(await exists(abs(s.projectDir, 'AGENTS.md'))).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await exists(abs(s.projectDir, 'AGENTS.md'))).toBe(false);
  });
});

describe('stack skills on a Cursor install (AC4, BR4)', () => {
  it('AC4: skills add rn-core → .cursor/skills/rn-core/ = the source files (references byte for byte), name + description + disable-model-invocation, recorded and excluded; no .claude/ or .agents/', async () => {
    const s = await project('no-manifest');
    await initAgents(s.projectDir, ['cursor']);
    await addStackSkill(s.projectDir, 'rn-core');
    const src = await sourceSkill('rn-core');
    const dest = abs(s.projectDir, '.cursor/skills/rn-core');
    expect(await listTree(dest)).toEqual([...src.files].sort());
    for (const f of src.files.filter((x) => x !== 'SKILL.md')) {
      expect(await readFile(abs(dest, f), 'utf8'), f).toBe(await readFile(path.join(REPO_ROOT, ...src.dir.split('/'), ...f.split('/')), 'utf8'));
    }
    const fm = parsedFrontmatter(await readFile(abs(dest, 'SKILL.md'), 'utf8'));
    expect(fm).toEqual({ name: 'rn-core', description: await sourceDescription(`${src.dir}/SKILL.md`), 'disable-model-invocation': true });
    const rec = await readRecord(s.projectDir);
    expect(rec.skills).toEqual(['rn-core']);
    expect(rec.excludeEntries ?? []).toContain('/.cursor/skills/rn-core/');
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
    expect(await exists(abs(s.projectDir, '.agents'))).toBe(false);
  });

  it('AC4: --learn shallow on RN bare → the suggested stack skills land in .cursor/skills/', async () => {
    const s = await project('bare');
    await initLearn(s.projectDir, ['cursor'], 'shallow');
    const dirs = await dirNames(abs(s.projectDir, '.cursor/skills'));
    for (const n of ['rn-core', 'rn-testing', 'ts-core']) expect(dirs, n).toContain(n);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
    expect(await exists(abs(s.projectDir, '.agents'))).toBe(false);
  });

  it('AC4: update to a newer package keeps an added stack skill in .cursor/skills/', async () => {
    const s = await project('no-manifest');
    const content = await changedContent('OLD-PACKAGE-MARKER-c51b');
    await initAgents(s.projectDir, ['cursor'], { version: OLD, contentRoot: content });
    await addSkills(s.projectDir, ['rn-core'], { version: OLD, contentRoot: content });
    expect(await exists(abs(s.projectDir, '.cursor/skills/rn-core/SKILL.md'))).toBe(true);
    await updateIn(s.projectDir);
    expect(await text(s.projectDir, '.cursor/skills/mk-feat/SKILL.md')).not.toContain('OLD-PACKAGE-MARKER-c51b');
    expect(await exists(abs(s.projectDir, '.cursor/skills/rn-core/SKILL.md'))).toBe(true);
    expect((await readRecord(s.projectDir)).skills).toEqual(['rn-core']);
  });
});

describe('init --agent cursor: permissions (AC5, BR5)', () => {
  it('AC5: one output line names every allow prefix and .cursor/permissions.json; no permissions or settings file written', async () => {
    const s = await project();
    const { out } = await initAgents(s.projectDir, ['cursor']);
    const allowLines = lines(out.all()).filter((l) => ALWAYS_PREFIXES.every((p) => l.includes(p)));
    expect(allowLines, out.all()).toHaveLength(1);
    expect(allowLines[0]).toContain('Cursor');
    expect(allowLines[0]).toContain('.cursor/permissions.json');
    expect(await exists(abs(s.projectDir, '.cursor/permissions.json'))).toBe(false);
    expect((await listTree(abs(s.projectDir, '.cursor'))).filter((r) => /settings|permission/i.test(r))).toEqual([]);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
    expect((await readRecord(s.projectDir)).settings ?? null).toBeNull();
  });

  it('AC5: the README has a Cursor section that shows the .cursor/permissions.json terminalAllowlist format', async () => {
    const readme = (await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8')).replace(/\r\n/g, '\n');
    const section = readmePart(readme, 'Cursor');
    expect(section, 'no Cursor section (heading or <summary>)').not.toBe('');
    expect(section).toContain('.cursor/permissions.json');
    expect(section).toContain('terminalAllowlist');
    expect(section).toContain('--agent cursor');
  });
});

describe('record, update, uninstall (AC6, BR6)', () => {
  it('AC6: record agents [cursor] matches the schema; files and exclude list the skills, the subagent and AGENTS.md; git status clean', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    const rec = await readRecord(s.projectDir);
    expect(rec.agents).toEqual(['cursor']);
    expect(() => InstallRecordSchema.parse(rec)).not.toThrow();
    const paths = rec.files.map((f) => f.path);
    for (const p of ['.cursor/skills/mk-feat/SKILL.md', TESTER]) expect(paths, p).toContain(p);
    const entries = rec.excludeEntries ?? [];
    for (const flow of await flowNames()) expect(entries, flow).toContain(`/.cursor/skills/${flow}/`);
    expect(entries).toContain(`/${TESTER}`);
    expect(entries).toContain('/AGENTS.md');
    expect(excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8')).filter((l) => l.trim() !== '')).toEqual(entries);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC6: update after a package content change rewrites the flow skill and the subagent; agents kept; no .claude/', async () => {
    const s = await project();
    const marker = 'OLD-PACKAGE-MARKER-c51b';
    await initAgents(s.projectDir, ['cursor'], { version: OLD, contentRoot: await changedContent(marker) });
    expect(await text(s.projectDir, '.cursor/skills/mk-feat/SKILL.md')).toContain(marker);
    expect(await text(s.projectDir, TESTER)).toContain(marker);
    await updateIn(s.projectDir);
    expect(await text(s.projectDir, '.cursor/skills/mk-feat/SKILL.md')).not.toContain(marker);
    expect(await text(s.projectDir, TESTER)).not.toContain(marker);
    expect((await readRecord(s.projectDir)).agents).toEqual(['cursor']);
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
  });

  it('AC6: update after a flow left the package → its .cursor/skills/ folder is removed, no empty folder left', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor'], { version: OLD, contentRoot: await changedContent('OLD-c51b', ['mk-zzz-gone']) });
    expect(await exists(abs(s.projectDir, '.cursor/skills/mk-zzz-gone/SKILL.md'))).toBe(true);
    await updateIn(s.projectDir);
    expect(await exists(abs(s.projectDir, '.cursor/skills/mk-zzz-gone'))).toBe(false);
    expect(await dirNames(abs(s.projectDir, '.cursor/skills'))).toEqual(await flowNames());
  });

  it('AC6: uninstall → no .cursor/, AGENTS.md or .maestrokit/; tree and exclude as before init; git status clean', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['cursor']);
    await uninstallIn(s.projectDir, { yes: true });
    for (const rel of ['.cursor', 'AGENTS.md', '.maestrokit']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC6: uninstall keeps the user\'s own .cursor/ skill, subagent and rule', async () => {
    const s = await project('bare', {
      files: {
        '.cursor/skills/my-skill/SKILL.md': '---\nname: my-skill\ndescription: mine\n---\n',
        '.cursor/agents/mine.md': '---\nname: mine\ndescription: mine\n---\n',
        '.cursor/rules/team.mdc': '---\nalwaysApply: true\n---\nUse pnpm.\n',
      },
    });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['cursor']);
    expect(await exists(abs(s.projectDir, TESTER))).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC6: claude + cursor → init, update, uninstall leaves the tree and the exclude as before init', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['claude', 'cursor'], { version: OLD });
    expect([...((await readRecord(s.projectDir)).agents ?? [])].sort()).toEqual(['claude', 'cursor']);
    await updateIn(s.projectDir);
    for (const rel of ['.claude/commands/mk-feat.md', '.cursor/skills/mk-feat/SKILL.md', TESTER, 'AGENTS.md']) expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('init output (AC7, BR7)', () => {
  it('AC7: cursor → "Cursor: N skills · 1 subagent", the Cursor Done line, the learn hint with /mk-learn-shallow; no Claude, Codex or Antigravity lines', async () => {
    const s = await project();
    const { out } = await initAgents(s.projectDir, ['cursor']);
    const ls = lines(out.stdout());
    expect(ls.map((l) => l.trim())).toContain(`Cursor: ${(await flowNames()).length} skills · 1 subagent`);
    const done = ls.indexOf(CURSOR_DONE_LINE);
    expect(done, out.stdout()).toBeGreaterThanOrEqual(0);
    expect(ls.slice(done + 1).join('\n')).toContain('`/mk-learn-shallow`');
    expect(out.stdout()).not.toContain(CLAUDE_DONE_LINE);
    expect(out.stdout()).not.toContain(CODEX_DONE_LINE);
    expect(out.stdout()).not.toContain('$mk-');
    expect(ls.some((l) => /^\s*(Claude Code|Codex|Antigravity):/.test(l))).toBe(false);
  });

  it('AC7: claude + cursor, --learn shallow → both Done lines; Next lines name /mk-learn-shallow in Claude Code and in Cursor', async () => {
    const s = await project();
    const stdout = await initLearn(s.projectDir, ['claude', 'cursor'], 'shallow');
    const ls = lines(stdout);
    expect(ls).toContain(CLAUDE_DONE_LINE);
    expect(ls).toContain(CURSOR_DONE_LINE);
    const next = ls.filter((l) => l.startsWith('Next: type `/mk-learn-shallow`'));
    expect(next.some((l) => l.includes(' in Claude Code ')), stdout).toBe(true);
    expect(next.some((l) => l.includes(' in Cursor ')), stdout).toBe(true);
    expect(stdout).not.toContain('$mk-');
  });
});
