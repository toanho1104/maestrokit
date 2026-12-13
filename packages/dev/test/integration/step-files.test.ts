import { realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { stripCodexNotes } from '@maestrokit/core/codex.js';
import * as installSet from '@maestrokit/core/install-set.js';
import { bodyOf, CODEX_STEP_FILES, COMMAND_REF, expectedCodexSkills, flowNames, initAgents } from '../helpers/codex.js';
import { sourceSkill } from '../helpers/content.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { asPreviousInstall, STEP_SKILLS, stepTree, STEPS_REL } from '../helpers/steps.js';
import { exists, listTree, removeDir, REPO_ROOT, sha256Hex, writeText, type FixtureName } from '../helpers/temp.js';
import { addSkills, excludeBlock, projectState, readRecord, uninstallIn, updateIn } from '../helpers/update.js';
import { maestrokit } from '../../src/edition.js';

// Step skills out of the skill menus: init / update / uninstall with `.maestrokit/steps/` (BR1–BR6; AC1, AC2, AC3, AC4, AC5).
// Changed for git-required init (BR2): init installs no stack skill; where a test needs stack skills they are added after init
// (`addSkills`, as the learn step / `skills add` do).

/** Stack skills the learn step suggests for RN bare. */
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
async function project(fixture: FixtureName = 'bare', options?: SetupOptions): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');
const dirNames = async (dir: string): Promise<string[]> => {
  if (!(await exists(dir))) return [];
  return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
};
const lines = (t: string): string[] => t.replace(/\r\n/g, '\n').split('\n');

/** Every step file a Claude-only install should hold: each source file of each step skill, steps-relative. */
async function expectedStepFiles(): Promise<string[]> {
  const out: string[] = [];
  for (const name of STEP_SKILLS) for (const rel of (await sourceSkill(name)).files) out.push(`${name}/${rel}`);
  return out.sort();
}
/** Step files whose source holds a Codex note: written without it when Codex is not installed. */
const CODEX_NOTED: readonly string[] = ['mk-clarify/SKILL.md', 'mk-debug/SKILL.md', 'mk-doc/SKILL.md'];
const STEP_PATH_OF = /\.agents\/skills\/mk-(clarify|plan|implement|knowledge|debug|test)\b/;

describe('init (Claude Code) puts the step skills in .maestrokit/steps/ (BR1, BR4, AC1)', () => {
  // Changed for step files without Codex notes: without Codex, files whose source holds a Codex note are written without it
  // (covered in step-files-codex-notes.test.ts); every other step file stays a byte copy.
  it('AC1: RN bare → .maestrokit/steps/<6>/SKILL.md (+ references) are byte copies of the source, frontmatter kept', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude']);
    expect(await stepTree(s.projectDir)).toEqual(await expectedStepFiles());
    for (const name of STEP_SKILLS) {
      const src = await sourceSkill(name);
      for (const rel of src.files) {
        const installed = await readFile(abs(s.projectDir, `${STEPS_REL}/${name}/${rel}`));
        const source = await readFile(abs(REPO_ROOT, `${src.dir}/${rel}`));
        if (CODEX_NOTED.includes(`${name}/${rel}`)) {
          // Changed for the Codex form of the learn command in mk-doc: the source keeps its Codex notes, the install strips them.
          expect(installed.toString('utf8'), `${name}/${rel}`).toBe(stripCodexNotes(source.toString('utf8')));
          continue;
        }
        expect(installed.equals(source), `${name}/${rel}`).toBe(true);
      }
    }
    expect(await stepTree(s.projectDir)).toContain('mk-plan/references/structure-first.md');
  });

  it('AC1: .claude/skills/ holds only the stack skills — no mk- step skill', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude']);
    expect(await dirNames(abs(s.projectDir, '.claude/skills'))).toEqual([]); // Changed for git-required init: no stack skill at init
    await addSkills(s.projectDir, RN_BARE_SKILLS);
    const skills = await dirNames(abs(s.projectDir, '.claude/skills'));
    expect(skills).toEqual(RN_BARE_SKILLS);
    expect(skills.filter((n) => n.startsWith('mk-'))).toEqual([]);
  });

  it('AC1: install.json lists every step file with the sha256 of the installed bytes', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude']);
    const recorded = (await readRecord(s.projectDir)).files.filter((f) => f.path.startsWith(`${STEPS_REL}/`));
    expect(recorded.map((f) => f.path).sort()).toEqual((await expectedStepFiles()).map((r) => `${STEPS_REL}/${r}`));
    for (const f of recorded) expect(f.sha256, f.path).toBe(sha256Hex(await readFile(abs(s.projectDir, f.path))));
    expect((await readRecord(s.projectDir)).files.filter((f) => f.path.startsWith('.claude/skills/mk-'))).toEqual([]);
  });

  // Changed for git-required init (BR2): init installs no stack skill → the skill count is 0.
  it('AC1: the summary adds "N step files in .maestrokit/steps/"; the skill count is 0 (no stack skill, no step skill)', async () => {
    const s = await project('bare');
    const { result, out } = await initAgents(s.projectDir, ['claude']);
    const n = (await stepTree(s.projectDir)).length;
    expect(n).toBeGreaterThan(0);
    expect(lines(out.stdout())).toContain(`  ${String(n)} step files in .maestrokit/steps/`);
    expect(result.counts.skills).toBe(0);
  });

  it('AC1: the exclude block has no .claude/skills/mk- entry (steps are covered by /.maestrokit/); git status clean', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude']);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    expect(block).toContain('/.maestrokit/');
    expect(block.filter((l) => l.includes('/skills/mk-') || l.includes(STEPS_REL))).toEqual([]);
    expect(await stepTree(s.projectDir)).not.toEqual([]);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC1: the install set reports stepFiles = the files under STEPS_DIR (and `files` includes them)', async () => {
    const s = await project('bare');
    const STEPS_DIR = (installSet as Record<string, unknown>).STEPS_DIR;
    expect(STEPS_DIR).toBe('.maestrokit/steps');
    const set = await installSet.computeInstallSet(s.projectDir, REPO_ROOT, maestrokit.name, ['claude']);
    const under = set.files.filter((f) => f.path.startsWith(`${STEPS_REL}/`)).length;
    expect(under).toBe((await expectedStepFiles()).length);
    expect((set as unknown as { stepFiles?: number }).stepFiles).toBe(under);
    expect(set.items.filter((i) => i.target.startsWith('.claude/skills/mk-'))).toEqual([]);
  });

  it('AC1: a step skill named in the record skills (`skills add`) is ignored — still no .claude/skills/mk-plan', async () => {
    const s = await project('bare');
    const set = await installSet.computeInstallSet(s.projectDir, REPO_ROOT, maestrokit.name, ['claude'], ['mk-plan', 'expo-core']);
    const targets = set.items.map((i) => i.target);
    expect(targets).not.toContain('.claude/skills/mk-plan');
    expect(targets).toContain('.claude/skills/expo-core');
    expect(set.files.some((f) => f.path === `${STEPS_REL}/mk-plan/SKILL.md`)).toBe(true);
  });
});

describe('init --agent codex: flows and stack skills only; mk-rules / mk-tester as step files (BR2, BR4, AC2)', () => {
  it('AC2: .agents/skills/ holds only the 7 flows + the stack skills', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const dirs = await dirNames(abs(s.projectDir, '.agents/skills'));
    expect(dirs).toEqual(await flowNames()); // Changed for git-required init: no stack skill at init
    expect(dirs).toEqual(await expectedCodexSkills());
    // Changed for mk-doc: it is a flow (a command) and a step skill, so its folder stays in .agents/skills/.
    const flows = await flowNames();
    for (const gone of ['mk-rules', 'mk-tester', ...STEP_SKILLS.filter((n) => !flows.includes(n))]) expect(dirs, gone).not.toContain(gone);
  });

  it('AC2: .maestrokit/steps/mk-rules.md and mk-tester.md exist, without frontmatter, recorded; the step folders too', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const recorded = (await readRecord(s.projectDir)).files.map((f) => f.path);
    for (const rel of CODEX_STEP_FILES) {
      const t = await text(s.projectDir, rel);
      expect(t.startsWith('---'), rel).toBe(false);
      expect(t.trim().length, rel).toBeGreaterThan(0);
      expect(recorded, rel).toContain(rel);
    }
    for (const name of STEP_SKILLS) expect(await exists(abs(s.projectDir, `${STEPS_REL}/${name}/SKILL.md`)), name).toBe(true);
  });

  it('AC2: mk-rules.md / mk-tester.md carry the source body (Codex rewrite): no .claude/ path, no /mk- command, no frontmatter keys', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const pairs = [
      [CODEX_STEP_FILES[0], 'rules/mk-rules.md'],
      [CODEX_STEP_FILES[1], 'agents/tester/mk-tester.md'],
    ] as const;
    for (const [rel, src] of pairs) {
      const t = await text(s.projectDir, rel);
      expect(t.includes('.claude/'), `${rel} has .claude/`).toBe(false);
      expect(COMMAND_REF.exec(t)?.[0], `${rel} has a /mk- command`).toBeUndefined();
      // the first heading of the source body is kept
      const heading = lines(bodyOf(await readFile(abs(REPO_ROOT, src), 'utf8'))).find((l) => l.startsWith('#'));
      expect(heading, src).toBeDefined();
      expect(t, rel).toContain(heading ?? '');
    }
    expect(await text(s.projectDir, CODEX_STEP_FILES[1])).toContain(`${STEPS_REL}/mk-test/SKILL.md`);
  });

  // Changed for the install by flow name: the tester preamble only on mk-feat and mk-fix, the rules pointer on those and their -fast forms.
  it('AC2: the flow block reads .maestrokit/steps/mk-rules.md and starts the tester by flow name; mk-doc and the learn flows get neither', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const TESTER = ['mk-feat', 'mk-fix'];
    const POINTER_ONLY = ['mk-feat-fast', 'mk-fix-fast'];
    const flows = await flowNames();
    for (const f of [...TESTER, ...POINTER_ONLY, 'mk-doc']) expect(flows, f).toContain(f);
    for (const flow of flows) {
      const body = bodyOf(await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`));
      const cut = body.indexOf('Input:');
      const block = cut === -1 ? body : body.slice(0, cut);
      const pointer = TESTER.includes(flow) || POINTER_ONLY.includes(flow);
      if (pointer) expect(block, flow).toContain('read `.maestrokit/steps/mk-rules.md`');
      else expect(body, flow).not.toContain('.maestrokit/steps/mk-rules.md');
      if (TESTER.includes(flow)) expect(block, flow).toContain('You are mk-tester: read `.maestrokit/steps/mk-tester.md`');
      else expect(body, flow).not.toContain('You are mk-tester');
      expect(block, flow).not.toContain('.agents/skills/mk-rules');
      expect(block, flow).not.toContain('.agents/skills/mk-tester');
    }
  });

  it('AC2: --agent both → Claude keeps .claude/agents/mk-tester.md and .claude/rules/mk-rules.md; Codex step files added; same step bytes', async () => {
    const s = await project('bare');
    const { out } = await initAgents(s.projectDir, ['claude', 'codex']);
    for (const rel of ['.claude/agents/mk-tester.md', '.claude/rules/mk-rules.md', ...CODEX_STEP_FILES]) {
      expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    }
    expect(await dirNames(abs(s.projectDir, '.claude/skills'))).toEqual([]); // Changed for git-required init: no stack skill at init
    expect(await stepTree(s.projectDir)).toEqual([...(await expectedStepFiles()), 'mk-rules.md', 'mk-tester.md'].sort());
    const n = (await stepTree(s.projectDir)).length;
    expect(lines(out.stdout())).toContain(`  ${String(n)} step files in .maestrokit/steps/`);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });
});

describe('installed Codex text names step files by .maestrokit/steps/ (BR3, AC3)', () => {
  it('AC3: no installed flow skill names .agents/skills/mk-clarify|plan|implement|knowledge|debug|test', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    for (const flow of await flowNames()) {
      const t = await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`);
      expect(STEP_PATH_OF.exec(t)?.[0], flow).toBeUndefined();
      expect(t, flow).not.toContain('.agents/skills/<skill>/');
    }
  });

  it('AC3: the installed mk-feat / mk-fix flow skills name `.maestrokit/steps/<skill>/SKILL.md`', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    for (const flow of ['mk-feat', 'mk-fix']) {
      expect(await text(s.projectDir, `.agents/skills/${flow}/SKILL.md`), flow).toContain('.maestrokit/steps/<skill>/SKILL.md');
    }
  });

  // Changed for step files without Codex notes: the files whose source holds a Codex note differ (no notes without Codex).
  it('AC3: step files hold the same bytes for --agent claude and --agent codex', async () => {
    const a = await project('bare');
    const b = await project('bare');
    await initAgents(a.projectDir, ['claude']);
    await initAgents(b.projectDir, ['codex']);
    // Files with Codex notes: the Codex install is the source, the Claude install is the same text without the notes.
    for (const rel of CODEX_NOTED) {
      const src = await readFile(abs(REPO_ROOT, `shared/${rel}`), 'utf8');
      expect(await text(b.projectDir, `${STEPS_REL}/${rel}`), rel).toBe(src);
      expect(await text(a.projectDir, `${STEPS_REL}/${rel}`), rel).toBe(stripCodexNotes(src));
    }
    const files = (await expectedStepFiles()).filter((rel) => !CODEX_NOTED.includes(rel));
    expect(files.length).toBeGreaterThan(0);
    for (const rel of files) {
      const x = await readFile(abs(a.projectDir, `${STEPS_REL}/${rel}`));
      expect(x.equals(await readFile(abs(b.projectDir, `${STEPS_REL}/${rel}`))), rel).toBe(true);
    }
  });
});

describe('token measure: menu entries before → after (AC7)', () => {
  it('AC7: Claude `/` loses the step skills; Codex `$` loses the step skills + mk-rules + mk-tester', async () => {
    const stack = 0; // Changed for git-required init: init installs no stack skill (they come from the learn step)
    const flows = (await flowNames()).length;
    const before = { claude: flows + STEP_SKILLS.length + stack, codex: flows + STEP_SKILLS.length + 2 + stack };
    const c = await project('bare');
    await initAgents(c.projectDir, ['claude']);
    const x = await project('bare');
    await initAgents(x.projectDir, ['codex']);
    const after = {
      claude: (await readdir(abs(c.projectDir, '.claude/commands'))).length + (await dirNames(abs(c.projectDir, '.claude/skills'))).length,
      codex: (await dirNames(abs(x.projectDir, '.agents/skills'))).length,
    };
    expect(after).toEqual({ claude: before.claude - STEP_SKILLS.length, codex: before.codex - STEP_SKILLS.length - 2 });
  });
});

describe('update from an install of the previous version (BR5, AC4)', () => {
  it('AC4: Claude — unchanged step copies leave .claude/skills/, steps are added; listed as removed / added', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude']);
    const old = await asPreviousInstall(s.projectDir, { claude: true });
    const { result, out } = await updateIn(s.projectDir);
    for (const name of STEP_SKILLS) expect(await exists(abs(s.projectDir, `.claude/skills/${name}`)), name).toBe(false);
    expect([...result.removed].sort()).toEqual(old);
    const added = (await expectedStepFiles()).map((r) => `${STEPS_REL}/${r}`);
    for (const rel of added) expect(result.added, rel).toContain(rel);
    expect(await stepTree(s.projectDir)).toEqual(await expectedStepFiles());
    expect(lines(out.stdout())).toContain(`  0 updated · ${String(added.length)} added · ${String(old.length)} removed`);
  });

  it('AC4: stack skills stay; the record and the exclude block follow (no .claude/skills/mk- left); git status clean', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude']);
    await addSkills(s.projectDir, RN_BARE_SKILLS); // Changed for git-required init: stack skills added after init
    await asPreviousInstall(s.projectDir, { claude: true });
    await updateIn(s.projectDir);
    expect(await dirNames(abs(s.projectDir, '.claude/skills'))).toEqual(RN_BARE_SKILLS);
    const record = await readRecord(s.projectDir);
    expect(record.files.filter((f) => f.path.startsWith('.claude/skills/mk-'))).toEqual([]);
    expect(record.files.filter((f) => f.path.startsWith(`${STEPS_REL}/`)).length).toBe((await expectedStepFiles()).length);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    expect(block.filter((l) => l.includes('/skills/mk-'))).toEqual([]);
    expect(record.excludeEntries).toEqual(block.filter((l) => l.trim() !== ''));
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC4: a step copy the user changed (.claude/skills/mk-plan/SKILL.md) is kept and listed; the step is still added', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude']);
    await asPreviousInstall(s.projectDir, { claude: true });
    const mine = '.claude/skills/mk-plan/SKILL.md';
    await writeText(abs(s.projectDir, mine), '# my plan\n');
    const { result, out } = await updateIn(s.projectDir);
    expect(await text(s.projectDir, mine)).toBe('# my plan\n');
    expect(result.kept).toEqual([mine]);
    expect(result.removed).not.toContain(mine);
    expect(lines(out.stdout())).toContain(`  kept (you changed it): ${mine}`);
    expect(await exists(abs(s.projectDir, `${STEPS_REL}/mk-plan/SKILL.md`))).toBe(true);
    expect(await exists(abs(s.projectDir, '.claude/skills/mk-test'))).toBe(false);
  });

  it('AC4: a second update → "Already up to date", nothing changed', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['claude']);
    await asPreviousInstall(s.projectDir, { claude: true });
    const first = await updateIn(s.projectDir);
    expect(first.result.upToDate).toBe(false);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { result, out } = await updateIn(s.projectDir);
    expect(result.upToDate).toBe(true);
    expect(out.stdout()).toContain('Already up to date');
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC4: Codex — .agents/skills/<step>/, mk-rules/, mk-tester/ removed; steps and the two step files added; second update up to date', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    await asPreviousInstall(s.projectDir, { codex: true });
    const { result } = await updateIn(s.projectDir);
    // Changed for mk-doc: a step skill that is also a flow (mk-doc) keeps its .agents/skills/ folder.
    const flowList = await flowNames();
    for (const name of ['mk-rules', 'mk-tester', ...STEP_SKILLS.filter((n) => !flowList.includes(n))]) expect(await exists(abs(s.projectDir, `.agents/skills/${name}`)), name).toBe(false);
    for (const rel of CODEX_STEP_FILES) {
      expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
      expect(result.added, rel).toContain(rel);
    }
    expect(await dirNames(abs(s.projectDir, '.agents/skills'))).toEqual(await expectedCodexSkills());
    expect((await updateIn(s.projectDir)).result.upToDate).toBe(true);
  });
});

describe('uninstall removes the steps with .maestrokit/ (BR6, AC5)', () => {
  it.each([
    ['claude', ['claude']],
    ['codex', ['codex']],
    ['both', ['claude', 'codex']],
  ] as const)('AC5: %s → steps installed, then uninstall leaves no .maestrokit/, no step file; tree as before init', async (_label, agents) => {
    const s = await project('bare');
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, agents);
    expect(await stepTree(s.projectDir)).not.toEqual([]);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await exists(abs(s.projectDir, '.maestrokit'))).toBe(false);
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC5: uninstall after an update from the previous version leaves no step file and no old step copy', async () => {
    const s = await project('bare');
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['claude']);
    await asPreviousInstall(s.projectDir, { claude: true });
    await updateIn(s.projectDir);
    expect(await stepTree(s.projectDir)).not.toEqual([]);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await listTree(abs(s.projectDir, '.claude'))).toEqual([]);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});
