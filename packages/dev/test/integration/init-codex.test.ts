import { realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { InstallRecordSchema } from '@maestrokit/core/schemas/record.js';
import {
  AGENTS_CLOSE, AGENTS_OPEN, agentsBlockBody, ALWAYS_PREFIXES, bodyOf, CLAUDE_DONE_LINE, CODEX_DONE_LINE, CODEX_RULES_REL,
  COMMAND_REF, commandsToCodex, count, expectedCodexSkills, flowNames, initAgents,
  initAgentsRejects, MK_RULES_DESCRIPTION, parsedFrontmatter, prefixRulePatterns, sourceDescription, TRACKED_NOTE,
} from '../helpers/codex.js';
import { expectedInstall, sourceSkills } from '../helpers/content.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { FLUTTER_APP_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { exists, listTree, readJson, removeDir, REPO_ROOT, type FixtureName } from '../helpers/temp.js';
import { addSkills, excludeBlock, projectState } from '../helpers/update.js';

// Codex support — `init --agent codex|both` (BR1–BR7; AC1–AC6).
// Changed for git-required init (BR2, BR3): init installs the flows only (no stack skill, no seeded command); stack skills come
// from the learn step / `skills add` (here: `addSkills` after init); the learn step's hint follows the Done line.

/** Stack skills the learn step suggests for RN bare; added after init where a test needs a stack skill. */
const RN_BARE_SKILLS = ['rn-core', 'rn-testing', 'ts-core'];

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
async function project(fixture: FixtureName, options?: SetupOptions): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}
const flutterProject = (): Promise<ProjectSetup> =>
  project('no-manifest', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC, 'lib/main.dart': MAIN_DART } });

const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');
const lines = (t: string): string[] => t.replace(/\r\n/g, '\n').trimEnd().split('\n');
const dirNames = async (dir: string): Promise<string[]> => {
  if (!(await exists(dir))) return [];
  return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
};
const fileNames = async (dir: string): Promise<string[]> => {
  if (!(await exists(dir))) return [];
  return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name).sort();
};
const codexSkillDirs = (projectDir: string): Promise<string[]> => dirNames(abs(projectDir, '.agents/skills'));
const word = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

interface CodexRecord {
  agents?: string[];
  agentsMd?: { path: string; created: boolean } | null;
  files: { path: string; sha256: string }[];
  excludeEntries: string[] | null;
}
const readRecord = (dir: string): Promise<CodexRecord> => readJson<CodexRecord>(abs(dir, '.maestrokit/install.json'));

/** Every installed Codex text file (project-relative POSIX). */
async function codexTextFiles(projectDir: string): Promise<string[]> {
  const out: string[] = [];
  for (const top of ['.agents', '.codex']) out.push(...(await listTree(abs(projectDir, top))).filter((r) => !r.endsWith('/')).map((r) => `${top}/${r}`));
  if (await exists(abs(projectDir, 'AGENTS.md'))) out.push('AGENTS.md');
  return out;
}

const MK_ASK = (): Promise<string> => readFile(path.join(REPO_ROOT, 'rules', 'mk-ask.md'), 'utf8');

describe('init --agent: record (AC1, BR1)', () => {
  it('AC1: --agent both → record agents claude + codex; the record still matches the schema', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude', 'codex']);
    const record = await readRecord(s.projectDir);
    expect([...(record.agents ?? [])].sort()).toEqual(['claude', 'codex']);
    expect(() => InstallRecordSchema.parse(record)).not.toThrow();
    const paths = record.files.map((f) => f.path);
    for (const p of ['.claude/commands/mk-feat.md', '.agents/skills/mk-feat/SKILL.md', CODEX_RULES_REL]) expect(paths, p).toContain(p);
  });
});

describe('init --agent codex: layout (AC2, BR2)', () => {
  it('AC2: RN bare → every expected .agents/skills/<name>/ (the flows only) with SKILL.md + agents/openai.yaml; nothing under .claude/', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const expected = await expectedCodexSkills();
    expect(expected).not.toContain('mk-ask');
    expect(await codexSkillDirs(s.projectDir)).toEqual(expected);
    for (const name of expected) {
      expect(await exists(abs(s.projectDir, `.agents/skills/${name}/SKILL.md`)), name).toBe(true);
      expect(await exists(abs(s.projectDir, `.agents/skills/${name}/agents/openai.yaml`)), name).toBe(true);
    }
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
  });

  it('AC2: every agents/openai.yaml sets policy.allow_implicit_invocation: false', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    await addSkills(s.projectDir, RN_BARE_SKILLS); // Changed for git-required init: stack skills added after init
    for (const name of await expectedCodexSkills(RN_BARE_SKILLS)) {
      const yaml = parse(await text(s.projectDir, `.agents/skills/${name}/agents/openai.yaml`)) as { policy?: { allow_implicit_invocation?: unknown } };
      expect(yaml.policy?.allow_implicit_invocation, name).toBe(false);
    }
  });

  it('AC2: SKILL.md frontmatter is name + description only; name = folder; description from the source', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    await addSkills(s.projectDir, RN_BARE_SKILLS); // Changed for git-required init: stack skills added after init
    const sources = new Map<string, string>();
    const flows = await flowNames();
    for (const sk of await sourceSkills()) sources.set(sk.name, `${sk.dir}/SKILL.md`);
    // Changed for mk-doc: it is a command (a flow in Codex) and also a step skill; the flow wins, as for mk-feat.
    for (const flow of flows) sources.set(flow, `commands/${flow}.md`);
    sources.set('mk-tester', 'agents/tester/mk-tester.md');
    for (const name of await expectedCodexSkills(RN_BARE_SKILLS)) {
      const fm = parsedFrontmatter(await text(s.projectDir, `.agents/skills/${name}/SKILL.md`));
      expect(Object.keys(fm).sort(), name).toEqual(['description', 'name']);
      expect(fm.name, name).toBe(name);
      if (name === 'mk-rules') {
        expect(fm.description).toBe(MK_RULES_DESCRIPTION);
        continue;
      }
      const src = sources.get(name);
      if (src === undefined) throw new Error(`no source for ${name}`);
      expect(fm.description, name).toBe(commandsToCodex(await sourceDescription(src)));
    }
  });

  it('AC2: skill references/ are copied byte for byte; flow skills hold only SKILL.md + agents/openai.yaml', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    await addSkills(s.projectDir, RN_BARE_SKILLS); // Changed for git-required init: stack skills added after init
    // Changed for mk-doc: a name that is also a flow (command) is a flow here, not its step skill.
    const flows = new Set(await flowNames());
    const byName = new Map((await sourceSkills()).filter((sk) => !flows.has(sk.name)).map((sk) => [sk.name, sk]));
    expect(await codexSkillDirs(s.projectDir)).toEqual(await expectedCodexSkills(RN_BARE_SKILLS));
    for (const name of await expectedCodexSkills(RN_BARE_SKILLS)) {
      const dest = abs(s.projectDir, `.agents/skills/${name}`);
      const src = byName.get(name);
      if (src === undefined) {
        expect(await listTree(dest), name).toEqual(['SKILL.md', 'agents/openai.yaml']);
        continue;
      }
      expect(await listTree(dest), name).toEqual([...src.files, 'agents/openai.yaml'].sort());
      for (const rel of src.files.filter((f) => f !== 'SKILL.md')) {
        const installed = await readFile(abs(dest, rel));
        expect(installed.equals(await readFile(abs(abs(REPO_ROOT, src.dir), rel))), `${name}/${rel}`).toBe(true);
      }
    }
  });

  it('AC2: an existing .agents/skills/mk-feat/ → PATH_COLLISION, nothing written', async () => {
    const s = await project('bare', { files: { '.agents/skills/mk-feat/SKILL.md': '# mine\n' } });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const error = await initAgentsRejects(s.projectDir, ['codex']);
    expect(error instanceof MaestroError && error.code === 'PATH_COLLISION').toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('init --agent codex: text (AC3, BR3)', () => {
  it.each([
    ['RN bare', () => project('bare')],
    ['RN expo', () => project('expo')],
    ['Flutter app', flutterProject],
  ])('AC3: %s → no installed Codex text has a .claude/ path, a /mk- command or $ARGUMENTS', async (_label, make) => {
    const s = await make();
    await initAgents(s.projectDir, ['codex']);
    const files = await codexTextFiles(s.projectDir);
    expect(files.length).toBeGreaterThan(10);
    for (const rel of files) {
      const t = await text(s.projectDir, rel);
      expect(t.includes('.claude/'), `${rel} has .claude/`).toBe(false);
      expect(COMMAND_REF.exec(t)?.[0], `${rel} has a /mk- command`).toBeUndefined();
      expect(t.includes('$ARGUMENTS'), `${rel} has $ARGUMENTS`).toBe(false);
    }
  });

  it('AC3: each flow skill starts with the Codex block (mk-rules, generic subagent, no history, ⚠ tester not independent)', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const flows = await flowNames();
    expect(flows).toEqual(['mk-doc', 'mk-feat', 'mk-feat-fast', 'mk-fix', 'mk-fix-fast', 'mk-learn-deep', 'mk-learn-shallow']);
    // Retargeted: the block is only for the flows that start the tester; mk-doc and the learn flows have none.
    for (const flow of flows.filter((f) => ['mk-feat', 'mk-fix'].includes(f))) {
      const body = bodyOf(await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`));
      const input = body.indexOf('Input:');
      expect(input, flow).toBeGreaterThan(0);
      const block = body.slice(0, input);
      // Changed for step skills out (BR2): the tester brief is the step file .maestrokit/steps/mk-tester.md.
      for (const needle of ['mk-rules', 'generic subagent', 'no conversation history', '⚠ tester not independent', 'You are mk-tester: read `.maestrokit/steps/mk-tester.md`']) {
        expect(block, `${flow}: ${needle}`).toContain(needle);
      }
    }
    // the fast flows keep the rules pointer, with no tester preamble
    for (const flow of flows.filter((f) => ['mk-feat-fast', 'mk-fix-fast'].includes(f))) {
      const t = await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`);
      expect(t, `${flow}: pointer`).toContain('mk-rules');
      expect(t, `${flow}: preamble`).not.toContain('⚠ tester not independent');
    }
    for (const flow of flows.filter((f) => ['mk-doc', 'mk-learn-deep', 'mk-learn-shallow'].includes(f))) {
      const body = bodyOf(await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`));
      const block = body.slice(0, Math.max(body.indexOf('Input:'), 0));
      for (const needle of ['mk-rules', 'generic subagent', '⚠ tester not independent', 'mk-tester']) expect(block, `${flow}: ${needle}`).not.toContain(needle);
    }
  });
});

describe('init --agent codex: AGENTS.md (AC4, BR4)', () => {
  it('AC4: no AGENTS.md → created with the marked mk-ask block; record agentsMd created', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const t = await text(s.projectDir, 'AGENTS.md');
    expect(count(t, AGENTS_OPEN)).toBe(1);
    expect(count(t, AGENTS_CLOSE)).toBe(1);
    expect(agentsBlockBody(t)?.trim()).toBe((await MK_ASK()).replace(/\r\n/g, '\n').trim());
    expect((await readRecord(s.projectDir)).agentsMd).toEqual({ path: 'AGENTS.md', created: true });
  });
});

describe('init --agent codex: command rules (AC5, BR5)', () => {
  const patterns = async (s: ProjectSetup): Promise<string[]> => prefixRulePatterns(await text(s.projectDir, CODEX_RULES_REL)).map((p) => p.join(' ')).sort();

  // Changed for git-required init (BR2): no seeded command → the always prefixes only, for every project kind.
  it.each([
    ['RN Expo', () => project('expo')],
    ['Flutter app', flutterProject],
  ])('AC5: %s → .codex/rules/maestrokit.rules has a prefix_rule per always prefix only; recorded', async (_label, make) => {
    const s = await make();
    await initAgents(s.projectDir, ['codex']);
    expect(await patterns(s)).toEqual([...ALWAYS_PREFIXES].sort());
    expect((await readRecord(s.projectDir)).files.map((f) => f.path)).toContain(CODEX_RULES_REL);
  });
});

describe('init --agent codex|both: exclude and output (AC6, BR6, BR7)', () => {
  it('AC6: codex → exclude lists every .agents/skills/<name>/, the rules file and the created AGENTS.md; git status clean', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const entries = (await readRecord(s.projectDir)).excludeEntries ?? [];
    for (const name of await expectedCodexSkills()) expect(entries, name).toContain(`/.agents/skills/${name}/`);
    expect(entries).toContain(`/${CODEX_RULES_REL}`);
    expect(entries).toContain('/AGENTS.md');
    expect(excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8')).filter((l) => l.trim() !== '')).toEqual(entries);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC6: an AGENTS.md the user already has (tracked) → not in the exclude; one stderr note; only it shows in git status', async () => {
    const s = await project('bare', { files: { 'AGENTS.md': '# Team rules\n' } });
    const { out } = await initAgents(s.projectDir, ['codex']);
    expect((await readRecord(s.projectDir)).excludeEntries ?? []).not.toContain('/AGENTS.md');
    expect(count(out.stderr(), TRACKED_NOTE)).toBe(1);
    expect(await gitStatus(s.repoDir)).toEqual([' M AGENTS.md']);
  });

  // Changed for git-required init (BR3): the learn step's hint follows the Done line (no longer last).
  it('AC6: codex → one Codex counts line, no Claude line, the Codex Done line before the learn hint', async () => {
    const s = await project('bare');
    const { out } = await initAgents(s.projectDir, ['codex']);
    const ls = lines(out.stdout());
    const n = (await expectedCodexSkills()).length;
    expect(ls.map((l) => l.trim())).toContain(`Codex: ${n} skills · 1 rules file`);
    expect(ls.some((l) => l.trim().startsWith('Claude Code:'))).toBe(false);
    expect(out.stdout()).not.toContain(CLAUDE_DONE_LINE);
    const done = ls.indexOf(CODEX_DONE_LINE);
    expect(done).toBeGreaterThanOrEqual(0);
    expect(ls.slice(done + 1).join('\n')).toContain('$mk-learn-shallow');
  });

  it('AC6: both → both trees installed, a counts line and a Done line per agent; git status clean', async () => {
    const s = await project('bare');
    const { out } = await initAgents(s.projectDir, ['claude', 'codex']);
    const expected = await expectedInstall();
    expect((await fileNames(abs(s.projectDir, '.claude/commands'))).map((f) => `.claude/commands/${f}`)).toEqual(expected.commands);
    expect(await dirNames(abs(s.projectDir, '.claude/skills'))).toEqual(expected.skills);
    const codex = await expectedCodexSkills();
    expect(await codexSkillDirs(s.projectDir)).toEqual(codex);
    const ls = lines(out.stdout()).map((l) => l.trim());
    const claudeCounts = `${word(expected.commands.length, 'command')} · ${word(expected.agents.length, 'agent')} · ${word(expected.skills.length, 'skill')} · ${word(expected.rules.length, 'rule')}`;
    expect(ls.some((l) => l.startsWith('Claude Code:') && l.includes(claudeCounts)), out.stdout()).toBe(true);
    expect(ls).toContain(`Codex: ${codex.length} skills · 1 rules file`);
    expect(ls).toContain(CLAUDE_DONE_LINE);
    expect(ls).toContain(CODEX_DONE_LINE);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  // Removed for git-required init (BR3): "codex only, 20 source files → the learn hint" — replaced by the learn step (init-git-learn.test.ts AC3).
});
