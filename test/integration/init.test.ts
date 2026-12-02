import { realpathSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MaestroError } from '../../src/core/errors.js';
import { InstallRecordSchema } from '../../src/core/schemas/record.js';
import {
  expectedInstall, librarySkillNames, processSkillNames, RN_PROFILE_PATH, sourceCommandFiles, sourceRoleFiles, sourceRuleFiles,
  sourceSkills, stackSkillNames,
} from '../helpers/content.js';
import { installedSkillMdMismatches, skillMdParts } from '../helpers/skill-md.js';
import { git, gitExcludePath, gitStatus } from '../helpers/git.js';
import {
  DART_PROFILE_PATH, DART_PUBSPEC, DART_STACK_SKILLS, FLUTTER_APP_PUBSPEC, FLUTTER_CORE_SKILLS, FLUTTER_PLUGIN_PUBSPEC,
  FLUTTER_PROFILE_PATH, INVALID_PUBSPEC_HINT, INVALID_PUBSPEC_MESSAGE, INVALID_YAML_PUBSPEC, LIST_PUBSPEC, MAIN_DART,
  OLD_PUBSPEC_WARNINGS, PLUGIN_STACK_SKILLS, PUBSPEC_WARNINGS,
} from '../helpers/pubspec.js';
import {
  FIXED_NOW, initIn, initRejects, setupProject, testPackageInfo, type ProjectSetup, type SetupOptions,
} from '../helpers/project.js';
import {
  exists, listTree, makeTempDir, readBytesOrNull, readJson, removeDir, REPO_ROOT, sha256Hex, snapshotTree, writeText,
  type FixtureName,
} from '../helpers/temp.js';

let savedCeiling: string | undefined;
beforeAll(() => {
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
  // keep git from finding a repository above the temp dirs (no-git cases)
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

const isCode = (code: string) => (e: unknown) => e instanceof MaestroError && e.code === code;
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const dirNames = async (dir: string): Promise<string[]> => {
  if (!(await exists(dir))) return [];
  return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
};
const fileNames = async (dir: string): Promise<string[]> => {
  if (!(await exists(dir))) return [];
  return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name).sort();
};
const installedSkills = (projectDir: string): Promise<string[]> => dirNames(path.join(projectDir, '.claude', 'skills'));
const stagingLeft = async (projectDir: string): Promise<string[]> =>
  (await readdir(projectDir)).filter((n) => n.startsWith('.maestrokit-staging'));

interface RecordFile { path: string; sha256: string }
interface InstallRecordJson {
  recordVersion: number;
  packageVersion: string;
  installedAt: string;
  stack: { id: string; variant: string } | null;
  files: RecordFile[];
  excludeEntries: string[] | null;
}
const readRecord = (projectDir: string): Promise<InstallRecordJson> => readJson<InstallRecordJson>(path.join(projectDir, '.maestrokit', 'install.json'));

/** Lines between the maestrokit markers of an exclude file. */
function excludeBlock(text: string): string[] {
  const all = text.replace(/\r\n/g, '\n').split('\n');
  const start = all.findIndex((l) => l.startsWith('# >>> maestrokit'));
  const end = all.findIndex((l) => l.startsWith('# <<< maestrokit'));
  if (start < 0 || end < start) throw new Error(`no maestrokit block in:\n${text}`);
  return all.slice(start + 1, end);
}

/** Project tree (without .git) plus the exclude bytes: "nothing changed" means both are equal. */
async function state(s: ProjectSetup): Promise<{ tree: Map<string, string>; exclude: string | null }> {
  const excludePath = path.join(s.repoDir, '.git', 'info', 'exclude');
  const bytes = await readBytesOrNull(excludePath).catch(() => null);
  return { tree: await snapshotTree(s.root, { skip: noGit }), exclude: bytes === null ? null : sha256Hex(bytes) };
}
/** Skips every .git folder or file (repo, worktree) at any depth. */
const noGit = (rel: string): boolean => rel.split('/').includes('.git');

describe('init install set (AC1, AC2, BR4)', () => {
  it('AC1: bare RN repo → commands, agents, process + bare stack skills under .claude/', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    const expected = await expectedInstall('bare');
    const claude = path.join(s.projectDir, '.claude');
    expect((await fileNames(path.join(claude, 'commands'))).map((f) => `.claude/commands/${f}`)).toEqual(expected.commands);
    expect((await fileNames(path.join(claude, 'agents'))).map((f) => `.claude/agents/${f}`)).toEqual(expected.agents);
    expect(await installedSkills(s.projectDir)).toEqual(expected.skills);
    for (const skill of ['mk-plan', 'mk-test', 'ts-core', 'rn-core', 'rn-testing']) expect(expected.skills).toContain(skill);
  });

  // Changed by install rules (BR4): .claude/rules/ now holds the package rules.
  it('AC1: bare → no expo skill, no library skill; .claude/rules holds only the package rules', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    const bare = await stackSkillNames('bare');
    const expoOnly = (await stackSkillNames('expo')).filter((n) => !bare.includes(n));
    expect(expoOnly.length).toBeGreaterThan(0);
    const skills = await installedSkills(s.projectDir);
    for (const n of expoOnly) expect(skills, n).not.toContain(n);
    for (const n of await librarySkillNames()) expect(skills, n).not.toContain(n);
    const rules = (await expectedInstall('bare')).rules;
    expect(rules.length).toBeGreaterThan(0);
    expect((await fileNames(path.join(s.projectDir, '.claude', 'rules'))).map((f) => `.claude/rules/${f}`)).toEqual(rules);
  });

  // Changed by install rules (BR5): SKILL.md gets a trimmed frontmatter (body unchanged); every other file is a byte copy.
  it('AC1: every installed file is byte-identical to the package content (SKILL.md: body identical)', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    for (const src of [...(await sourceCommandFiles()), ...(await sourceRoleFiles())]) {
      const folder = src.startsWith('commands/') ? 'commands' : 'agents';
      const installed = await readFile(path.join(s.projectDir, '.claude', folder, path.posix.basename(src)));
      expect(installed.equals(await readFile(abs(REPO_ROOT, src))), src).toBe(true);
    }
    const byName = new Map((await sourceSkills()).map((sk) => [sk.name, sk]));
    for (const name of (await expectedInstall('bare')).skills) {
      const src = byName.get(name);
      if (!src) throw new Error(`no source skill ${name}`);
      const dest = path.join(s.projectDir, '.claude', 'skills', name);
      expect(await listTree(dest), name).toEqual([...src.files]);
      for (const rel of src.files) {
        const installed = await readFile(abs(dest, rel));
        const source = await readFile(abs(abs(REPO_ROOT, src.dir), rel));
        if (rel === 'SKILL.md') {
          expect(skillMdParts(installed.toString('utf8'))?.body, `${name}/${rel}`).toBe(skillMdParts(source.toString('utf8'))?.body);
        } else {
          expect(installed.equals(source), `${name}/${rel}`).toBe(true);
        }
      }
    }
    for (const src of await sourceRuleFiles()) {
      const installed = await readFile(path.join(s.projectDir, '.claude', 'rules', path.posix.basename(src)));
      expect(installed.equals(await readFile(abs(REPO_ROOT, src))), src).toBe(true);
    }
  });

  it('AC1: writes nothing outside the project folder', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    const outside = (await listTree(s.root)).filter((rel) => !rel.startsWith('repo/'));
    expect(outside).toEqual([]);
  });

  it('AC1: react-native without source files still installs the bare stack (no empty-project refusal)', async () => {
    const s = await project('rn-no-source');
    await initIn(s.projectDir);
    expect(await installedSkills(s.projectDir)).toEqual((await expectedInstall('bare')).skills);
  });

  it('AC1: react-native only in devDependencies is detected', async () => {
    const s = await project('node-only', { devDependencies: { 'react-native': '0.81.0' } });
    await initIn(s.projectDir);
    expect(await installedSkills(s.projectDir)).toEqual((await expectedInstall('bare')).skills);
  });

  it('AC2: Expo repo → the Expo core and task skills from stack.yaml are added', async () => {
    const s = await project('expo');
    await initIn(s.projectDir);
    const skills = await installedSkills(s.projectDir);
    expect(skills).toEqual((await expectedInstall('expo')).skills);
    for (const n of await stackSkillNames('expo')) expect(skills, n).toContain(n);
    expect(skills).not.toContain('expo-router'); // library skill, never installed
  });

  it.each([['node-only'], ['no-manifest']] as const)('AC3/AC4: %s → common part only, no stack skills, no stack.yaml', async (fixture) => {
    const s = await project(fixture);
    await initIn(s.projectDir);
    expect(await installedSkills(s.projectDir)).toEqual((await expectedInstall(null)).skills);
    const rn = await stackSkillNames('expo');
    for (const n of rn) expect(await installedSkills(s.projectDir), n).not.toContain(n);
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'stack.yaml'))).toBe(false);
    expect((await readRecord(s.projectDir)).stack).toBeNull();
  });

  it('AC5: no git → installed, no .git created, excludeEntries null', async () => {
    const s = await project('bare', { git: false });
    await initIn(s.projectDir);
    expect(await installedSkills(s.projectDir)).toEqual((await expectedInstall('bare')).skills);
    expect(await exists(path.join(s.repoDir, '.git'))).toBe(false);
    expect((await readRecord(s.projectDir)).excludeEntries).toBeNull();
  });

  it('installs from the content root it is given (by convention)', async () => {
    const content = await makeTempDir('mk-content-');
    cleanup.push(content);
    const skill = '---\nname: beta\ndescription: d\nkind: role\ntier: 1\nversion: 1.0.0\n---\n# beta\n';
    await writeText(path.join(content, 'commands', 'mk-a.md'), '# a\n');
    await writeText(path.join(content, 'agents', 'x', 'mk-x.md'), '# x\n');
    await writeText(path.join(content, 'shared', 'beta', 'SKILL.md'), skill);
    const rule = '---\npaths: ["x/**"]\n---\n# core rule\n';
    await writeText(path.join(content, 'rules', 'mk-core.md'), rule);
    const s = await project('node-only');
    await initIn(s.projectDir, { contentRoot: content });
    // Changed in init allowlist (TEST-DISPUTE D1): init also writes settings.local.json (BR1, always rules).
    // Changed for install rules (TEST-DISPUTE D1): every rules/*.md of the content root is installed to .claude/rules/ (BR4),
    // copied byte for byte; SKILL.md gets the trimmed frontmatter (BR5).
    expect(await listTree(path.join(s.projectDir, '.claude'))).toEqual([
      'agents/mk-x.md',
      'commands/mk-a.md',
      'rules/mk-core.md',
      'settings.local.json',
      'skills/beta/SKILL.md',
    ]);
    expect(await readFile(path.join(s.projectDir, '.claude', 'rules', 'mk-core.md'), 'utf8')).toBe(rule);
    const installedSkill = await readFile(path.join(s.projectDir, '.claude', 'skills', 'beta', 'SKILL.md'), 'utf8');
    expect(installedSkillMdMismatches(installedSkill, skill)).toEqual([]);
  });
});

describe('init summary wording (BR5, BR6)', () => {
  const ONE_EACH = '1 command · 1 agent · 1 skill';
  const lastLine = (text: string): string => text.replace(/\r\n/g, '\n').trimEnd().split('\n').at(-1) ?? '';

  it('AC6: one command, one agent and one skill → stdout says "1 command · 1 agent · 1 skill"', async () => {
    const content = await makeTempDir('mk-content-');
    cleanup.push(content);
    const skill = '---\nname: beta\ndescription: d\nkind: role\ntier: 1\nversion: 1.0.0\n---\n# beta\n';
    await writeText(path.join(content, 'commands', 'mk-a.md'), '# a\n');
    await writeText(path.join(content, 'agents', 'x', 'mk-x.md'), '# x\n');
    await writeText(path.join(content, 'shared', 'beta', 'SKILL.md'), skill);
    const s = await project('node-only');
    const { out } = await initIn(s.projectDir, { contentRoot: content });
    expect(out.stdout()).toContain(ONE_EACH);
    expect(out.stdout()).not.toMatch(/\b1 (commands|agents|skills)\b/);
  });

  it('AC6: the bare install prints its counts with the right plural ("1 agent", "4 commands", "N skills")', async () => {
    const s = await project('bare');
    const { out } = await initIn(s.projectDir);
    const e = await expectedInstall('bare');
    const word = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
    expect(out.stdout()).toContain(
      `${word(e.commands.length, 'command')} · ${word(e.agents.length, 'agent')} · ${word(e.skills.length, 'skill')} · ${word(e.rules.length, 'rule')}`,
    );
  });

  it('AC7: stdout ends with the "Done. Type /mk-feat" line', async () => {
    const s = await project('bare');
    const { out } = await initIn(s.projectDir);
    expect(lastLine(out.stdout())).toBe('Done. Type `/mk-feat <description>` to start.');
  });
});

describe('init starter files (AC6, BR5)', () => {
  it('AC6 (p26 AC1): config.yml holds keepSpecs 0, language auto and testerModel inherit', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    const config: unknown = parse(await readFile(path.join(s.projectDir, '.maestrokit', 'config.yml'), 'utf8'));
    expect(config).toEqual({ keepSpecs: 0, language: 'auto', testerModel: 'inherit' });
  });

  it('AC6: stack.yaml is a byte copy of the react-native profile', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    const copy = await readFile(path.join(s.projectDir, '.maestrokit', 'stack.yaml'));
    expect(copy.equals(await readFile(RN_PROFILE_PATH))).toBe(true);
  });

  it('AC6: .maestrokit/ holds exactly config.yml, stack.yaml and install.json', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    expect(await listTree(path.join(s.projectDir, '.maestrokit'))).toEqual(['config.yml', 'install.json', 'stack.yaml']);
  });

  it('AC6: install.json matches the schema with version, stack, variant and timestamp', async () => {
    const s = await project('expo');
    await initIn(s.projectDir);
    const record = await readRecord(s.projectDir);
    expect(InstallRecordSchema.safeParse(record).success).toBe(true);
    expect(record.recordVersion).toBe(1);
    expect(record.packageVersion).toBe((await testPackageInfo()).version);
    expect(record.stack).toEqual({ id: 'react-native', variant: 'expo' });
    expect(new Date(record.installedAt).toISOString()).toBe(FIXED_NOW.toISOString());
  });

  it('AC6: install.json lists every installed .claude/ file with a matching sha256', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    const record = await readRecord(s.projectDir);
    const listed = new Map(record.files.map((f) => [f.path, f.sha256.replace(/^sha256:/, '')]));
    // Changed in init allowlist (BR5): .claude/settings.local.json is users' file, never in `files`.
    const installed = (await listTree(path.join(s.projectDir, '.claude')))
      .map((rel) => `.claude/${rel}`)
      .filter((rel) => rel !== '.claude/settings.local.json');
    expect(installed.length).toBeGreaterThan(0);
    for (const rel of installed) expect(listed.has(rel), rel).toBe(true);
    for (const [rel, sha] of listed) {
      expect(rel, rel).not.toContain('\\');
      expect(path.isAbsolute(rel), rel).toBe(false);
      expect(rel, rel).not.toBe('.maestrokit/install.json');
      expect(sha256Hex(await readFile(abs(s.projectDir, rel))), rel).toBe(sha);
    }
  });

  it('AC6: generated files hold no absolute path of the project', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    for (const rel of ['config.yml', 'install.json']) {
      const text = await readFile(path.join(s.projectDir, '.maestrokit', rel), 'utf8');
      expect(text, rel).not.toContain(s.root);
      expect(text, rel).not.toContain(s.root.split(path.sep).join('/'));
    }
  });
});

describe('init when already installed (AC7, BR6)', () => {
  it('AC7: second init → ALREADY_INSTALLED "maestrokit is already installed here", nothing changes', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    const before = await state(s);
    const { error } = await initRejects(s.projectDir, { now: () => new Date('2027-01-01T00:00:00.000Z') });
    expect(error).toSatisfy(isCode('ALREADY_INSTALLED'));
    expect((error as Error).message).toContain('maestrokit is already installed here');
    expect(await state(s)).toEqual(before);
  });

  it('AC7: an empty .maestrokit/ folder already counts as installed', async () => {
    const s = await project('bare');
    await mkdir(path.join(s.projectDir, '.maestrokit'));
    const before = await state(s);
    const { error } = await initRejects(s.projectDir);
    expect(error).toSatisfy(isCode('ALREADY_INSTALLED'));
    expect(await state(s)).toEqual(before);
  });

  it('AC7: installed is checked before collisions', async () => {
    const s = await project('bare', { files: { '.maestrokit/config.yml': 'keepSpecs: 0\n', '.claude/commands/mk-feat.md': 'mine\n' } });
    const { error } = await initRejects(s.projectDir);
    expect(error).toSatisfy(isCode('ALREADY_INSTALLED'));
  });
});

describe('init collisions (AC8, AC9, BR7)', () => {
  it('AC8: existing .claude/commands/mk-feat.md → PATH_COLLISION listing it, nothing written', async () => {
    const s = await project('bare', { files: { '.claude/commands/mk-feat.md': 'my own feat\n' } });
    const before = await state(s);
    const { error } = await initRejects(s.projectDir);
    expect(error).toSatisfy(isCode('PATH_COLLISION'));
    expect((error as MaestroError).paths).toContain('.claude/commands/mk-feat.md');
    expect(await state(s)).toEqual(before);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
  });

  it('AC8: lists every colliding path (command, agent, skill dir, empty skill dir)', async () => {
    const s = await project('bare', {
      files: {
        '.claude/commands/mk-feat.md': 'x\n',
        '.claude/agents/mk-tester.md': 'x\n',
        '.claude/skills/mk-test/SKILL.md': 'x\n',
      },
    });
    await mkdir(path.join(s.projectDir, '.claude', 'skills', 'mk-plan'), { recursive: true });
    const before = await state(s);
    const { error } = await initRejects(s.projectDir);
    expect(error).toSatisfy(isCode('PATH_COLLISION'));
    const paths = (error as MaestroError).paths.map((p) => p.replace(/\/$/, ''));
    for (const p of ['.claude/commands/mk-feat.md', '.claude/agents/mk-tester.md', '.claude/skills/mk-test', '.claude/skills/mk-plan']) {
      expect(paths, p).toContain(p);
    }
    expect(await state(s)).toEqual(before);
  });

  it('AC9: existing .claude/settings.json, other skills, agents and commands are unchanged and kept', async () => {
    const mine = {
      '.claude/settings.json': '{ "permissions": { "allow": [] } }\n',
      '.claude/skills/my-own/SKILL.md': '---\nname: my-own\n---\n# mine\n',
      '.claude/agents/reviewer.md': '# reviewer\n',
      '.claude/commands/deploy.md': '# deploy\n',
      'CLAUDE.md': '# team notes\n',
    };
    const s = await project('bare', { files: mine });
    await initIn(s.projectDir);
    for (const [rel, text] of Object.entries(mine)) {
      expect(await readFile(abs(s.projectDir, rel), 'utf8'), rel).toBe(text);
    }
    expect(await installedSkills(s.projectDir)).toEqual([...(await expectedInstall('bare')).skills, 'my-own'].sort());
  });
});

describe('init git exclude (AC10, BR8)', () => {
  it('AC10: one block covering .maestrokit/ and every installed path; old lines kept; git status clean', async () => {
    const s = await project('bare', { files: { '.gitignore': 'node_modules/\n' } });
    const excludePath = await gitExcludePath(s.projectDir);
    const oldLines = '# my own\n*.local\n';
    await writeFile(excludePath, oldLines);
    await initIn(s.projectDir);
    const text = await readFile(excludePath, 'utf8');
    expect(text.startsWith(oldLines)).toBe(true);
    expect(text.split('\n').filter((l) => l.startsWith('# >>> maestrokit'))).toHaveLength(1);
    const expected = await expectedInstall('bare');
    const block = excludeBlock(text).filter((l) => l.trim() !== '');
    // Changed in init allowlist (BR6): the block also lists .claude/settings.local.json.
    expect(block).toHaveLength(2 + expected.commands.length + expected.agents.length + expected.skills.length + expected.rules.length);
    expect(block.some((l) => l.replace(/^\//, '') === '.maestrokit/')).toBe(true);
    expect((await readRecord(s.projectDir)).excludeEntries).toEqual(block);
    expect(await readFile(path.join(s.projectDir, '.gitignore'), 'utf8')).toBe('node_modules/\n');
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC10: no .gitignore is created', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    expect(await exists(path.join(s.projectDir, '.gitignore'))).toBe(false);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC10: a missing info/exclude (and info/) is created', async () => {
    const s = await project('bare');
    await rm(path.join(s.repoDir, '.git', 'info'), { recursive: true, force: true });
    await initIn(s.projectDir);
    expect(excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8')).length).toBeGreaterThan(0);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC10: project in a monorepo subfolder → git status clean', async () => {
    const s = await project('bare', { subdir: 'apps/mobile' });
    await initIn(s.projectDir);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC1: project in apps/[mobile] of a repo → git status clean, block lines hold the escaped \\[mobile]', async () => {
    const s = await project('bare', { subdir: 'apps/[mobile]' });
    await initIn(s.projectDir);
    expect(await gitStatus(s.repoDir)).toEqual([]);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8')).filter((l) => l.trim() !== '');
    expect(block.length).toBeGreaterThan(0);
    for (const line of block) expect(line, line).toContain('apps/\\[mobile]/');
  });

  it('AC10: linked worktree → block in the exclude file git uses there, git status clean', async () => {
    const s = await project('bare');
    const wt = path.join(s.root, 'wt');
    await git(s.repoDir, ['worktree', 'add', '-q', '-b', 'wt', wt]);
    await initIn(wt);
    expect(excludeBlock(await readFile(await gitExcludePath(wt), 'utf8')).length).toBeGreaterThan(0);
    expect(await gitStatus(wt)).toEqual([]);
  });
});

describe('init all-or-nothing (AC11, BR9)', () => {
  it('AC11: a write failure mid-install (.claude/skills is a file) → error, project and exclude as before; fixed, re-run succeeds', async () => {
    const s = await project('bare', { files: { '.claude/skills': 'not a folder\n' } });
    const before = await state(s);
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(await state(s)).toEqual(before);
    expect(await stagingLeft(s.projectDir)).toEqual([]);
    await rm(path.join(s.projectDir, '.claude', 'skills'));
    await initIn(s.projectDir);
    expect(await installedSkills(s.projectDir)).toEqual((await expectedInstall('bare')).skills);
  });

  it('AC11: the exclude file cannot be written (it is a folder) → rolled back, no .claude/ or .maestrokit/ left; re-run succeeds', async () => {
    const s = await project('bare');
    const excludePath = await gitExcludePath(s.projectDir);
    await rm(excludePath, { force: true });
    await mkdir(excludePath, { recursive: true });
    const before = await snapshotTree(s.root, { skip: noGit });
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
    expect(await readdir(excludePath)).toEqual([]);
    expect(await exists(path.join(s.projectDir, '.claude'))).toBe(false);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
    expect(await stagingLeft(s.projectDir)).toEqual([]);
    await rm(excludePath, { recursive: true });
    await initIn(s.projectDir);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC4/BR3 (F1): the exclude was never written (it is a folder) → clean "Nothing was changed" hint, no restore-by-hand', async () => {
    const s = await project('bare');
    const excludePath = await gitExcludePath(s.projectDir);
    await rm(excludePath, { force: true });
    await mkdir(excludePath, { recursive: true });
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    const e = error as MaestroError;
    expect(e.hint ?? '').toContain('Nothing was changed');
    expect(e.hint ?? '').not.toContain('restore it by hand');
    expect(e.paths).toEqual([]);
  });

  it('AC11: an aborted signal (Ctrl-C) → INTERRUPTED, nothing left behind', async () => {
    const s = await project('bare');
    const before = await state(s);
    const controller = new AbortController();
    controller.abort();
    const { error } = await initRejects(s.projectDir, { signal: controller.signal });
    expect(error).toSatisfy(isCode('INTERRUPTED'));
    expect(await state(s)).toEqual(before);
    expect(await stagingLeft(s.projectDir)).toEqual([]);
  });

  it('AC11: invalid package.json → INVALID_MANIFEST "package.json is not valid JSON", nothing written', async () => {
    const s = await project('bare');
    await writeFile(path.join(s.projectDir, 'package.json'), '{ "dependencies": ');
    const before = await state(s);
    const { error } = await initRejects(s.projectDir);
    expect(error).toSatisfy(isCode('INVALID_MANIFEST'));
    expect((error as Error).message).toContain('package.json is not valid JSON');
    expect(await state(s)).toEqual(before);
  });

  it('AC11: success leaves no staging folder', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    expect(await stagingLeft(s.projectDir)).toEqual([]);
  });
});

describe('init determinism (AC14, BR11)', () => {
  it('AC14: two runs on copies of the same fixture → identical files except the install.json timestamp', async () => {
    const a = await project('expo');
    const b = await project('expo');
    await initIn(a.projectDir, { now: () => new Date('2026-01-01T00:00:00.000Z') });
    await initIn(b.projectDir, { now: () => new Date('2026-06-30T12:34:56.000Z') });
    const skipRecord = (rel: string): boolean => rel === '.git' || rel.startsWith('.git/') || rel === '.maestrokit/install.json';
    expect(await snapshotTree(b.projectDir, { skip: skipRecord })).toEqual(await snapshotTree(a.projectDir, { skip: skipRecord }));
    const ra = await readRecord(a.projectDir);
    const rb = await readRecord(b.projectDir);
    expect(ra.installedAt).not.toBe(rb.installedAt);
    expect({ ...rb, installedAt: '' }).toEqual({ ...ra, installedAt: '' });
    expect(await readFile(await gitExcludePath(b.projectDir), 'utf8')).toBe(await readFile(await gitExcludePath(a.projectDir), 'utf8'));
  });
});

// Flutter init — Flutter detection in init (BR1–BR7)
describe('init in a Flutter project (Flutter init)', () => {
  /** A folder with only pubspec.yaml (+ lib/main.dart and the fixture README), no package.json. */
  const flutterProject = (pubspec: string, options: SetupOptions = {}): Promise<ProjectSetup> =>
    project('no-manifest', { ...options, files: { 'pubspec.yaml': pubspec, 'lib/main.dart': MAIN_DART, ...options.files } });
  const flutterSkills = async (): Promise<string[]> => [...new Set([...(await processSkillNames()), ...FLUTTER_CORE_SKILLS])].sort();

  it('AC1: Flutter app → process + dart-core, flutter-core, flutter-testing installed', async () => {
    const s = await flutterProject(FLUTTER_APP_PUBSPEC);
    const { result } = await initIn(s.projectDir);
    expect(result.stack).toEqual({ id: 'flutter', variant: 'app' });
    const skills = await installedSkills(s.projectDir);
    expect(skills).toEqual(await flutterSkills());
    for (const n of await stackSkillNames('bare')) expect(skills, n).not.toContain(n);
  });

  it('AC1: stdout names "Flutter (app)", no stack warning on stderr', async () => {
    const s = await flutterProject(FLUTTER_APP_PUBSPEC);
    const { out, result } = await initIn(s.projectDir);
    expect(out.stdout()).toContain('Stack: Flutter (app)');
    expect(out.stderr()).not.toContain('no package.json');
    expect(out.stderr()).not.toContain('installed without stack skills');
    expect(result.warnings).toEqual([]);
  });

  it('AC1: .maestrokit/stack.yaml is a byte copy of the flutter profile (id: flutter)', async () => {
    const s = await flutterProject(FLUTTER_APP_PUBSPEC);
    await initIn(s.projectDir);
    const copy = await readFile(path.join(s.projectDir, '.maestrokit', 'stack.yaml'));
    expect(copy.equals(await readFile(FLUTTER_PROFILE_PATH))).toBe(true);
    expect((parse(copy.toString('utf8')) as { id: unknown }).id).toBe('flutter');
  });

  it('AC1: install.json stack is { flutter, app } and the record matches the schema', async () => {
    const s = await flutterProject(FLUTTER_APP_PUBSPEC);
    await initIn(s.projectDir);
    const record = await readRecord(s.projectDir);
    expect(InstallRecordSchema.safeParse(record).success).toBe(true);
    expect(record.stack).toEqual({ id: 'flutter', variant: 'app' });
  });

  it('AC1: the exclude block lists the Flutter skill folders and git status stays clean', async () => {
    const s = await flutterProject(FLUTTER_APP_PUBSPEC);
    await initIn(s.projectDir);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8')).filter((l) => l.trim() !== '');
    const bare = block.map((l) => l.replace(/^\//, '').replace(/\/$/, ''));
    for (const n of FLUTTER_CORE_SKILLS) expect(bare, n).toContain(`.claude/skills/${n}`);
    expect((await readRecord(s.projectDir)).excludeEntries).toEqual(block);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  // Changed in Dart package / Flutter plugin support (BR4): pure Dart and plugins now get a stack; the older "no stack" tests
  // for them were replaced by the describe block "init in a Flutter plugin / Dart package" below.

  it('AC5: no package.json and no pubspec.yaml → the combined warning, not the old one', async () => {
    const s = await project('no-manifest');
    const { out } = await initIn(s.projectDir);
    expect(out.stderr()).toContain(PUBSPEC_WARNINGS.none);
    expect(out.stderr()).not.toContain('no package.json here');
    expect(await installedSkills(s.projectDir)).toEqual((await expectedInstall(null)).skills);
    expect((await readRecord(s.projectDir)).stack).toBeNull();
  });

  it('BR5: package.json without React Native and no pubspec → the existing warning, unchanged', async () => {
    const s = await project('node-only');
    const { out } = await initIn(s.projectDir);
    expect(out.stderr()).toContain(PUBSPEC_WARNINGS.rnMissing);
    expect(out.stderr()).not.toContain('pubspec');
  });

  it.each([
    ['not valid YAML', INVALID_YAML_PUBSPEC],
    ['a YAML list (not a mapping)', LIST_PUBSPEC],
  ])('AC6: pubspec.yaml that is %s → INVALID_MANIFEST with message and hint, nothing written', async (_label, text) => {
    const s = await flutterProject(text);
    const before = await state(s);
    const { error, out } = await initRejects(s.projectDir);
    expect(error).toSatisfy(isCode('INVALID_MANIFEST'));
    expect((error as MaestroError).message).toBe(INVALID_PUBSPEC_MESSAGE);
    expect((error as MaestroError).hint).toBe(INVALID_PUBSPEC_HINT);
    expect(await state(s)).toEqual(before);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
    expect(await stagingLeft(s.projectDir)).toEqual([]);
    expect(out.stdout()).toBe('');
  });

  it('AC7: react-native package.json + Flutter pubspec → React Native (bare) is installed, no Flutter skill', async () => {
    const s = await project('bare', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC } });
    const { result, out } = await initIn(s.projectDir);
    expect(result.stack).toEqual({ id: 'react-native', variant: 'bare' });
    expect(out.stdout()).toContain('Stack: React Native (bare)');
    const skills = await installedSkills(s.projectDir);
    expect(skills).toEqual((await expectedInstall('bare')).skills);
    for (const n of FLUTTER_CORE_SKILLS) expect(skills, n).not.toContain(n);
    const copy = await readFile(path.join(s.projectDir, '.maestrokit', 'stack.yaml'));
    expect(copy.equals(await readFile(RN_PROFILE_PATH))).toBe(true);
  });

  it('AC7: package.json without React Native + Flutter pubspec → Flutter (app), no warning', async () => {
    const s = await project('node-only', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC } });
    const { result, out } = await initIn(s.projectDir);
    expect(result.stack).toEqual({ id: 'flutter', variant: 'app' });
    expect(out.stderr()).not.toContain('installed without stack skills');
    expect(await installedSkills(s.projectDir)).toEqual(await flutterSkills());
  });

  it('AC7/BR7: invalid package.json + Flutter pubspec → the existing package.json error stays, nothing written', async () => {
    const s = await project('bare', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC } });
    await writeFile(path.join(s.projectDir, 'package.json'), '{ "dependencies": ');
    const before = await state(s);
    const { error } = await initRejects(s.projectDir);
    expect(error).toSatisfy(isCode('INVALID_MANIFEST'));
    expect((error as Error).message).toContain('package.json is not valid JSON');
    expect(await state(s)).toEqual(before);
  });

  it('AC9: write failure mid-install in a Flutter project (.claude/skills is a file) → project and exclude as before', async () => {
    const s = await flutterProject(FLUTTER_APP_PUBSPEC, { files: { '.claude/skills': 'not a folder\n' } });
    const before = await state(s);
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(await state(s)).toEqual(before);
    expect(await stagingLeft(s.projectDir)).toEqual([]);
    await rm(path.join(s.projectDir, '.claude', 'skills'));
    await initIn(s.projectDir);
    expect(await installedSkills(s.projectDir)).toEqual(await flutterSkills());
  });

  it('AC9: the exclude cannot be written (it is a folder) after files were placed → rolled back, nothing left', async () => {
    const s = await flutterProject(FLUTTER_APP_PUBSPEC);
    const excludePath = await gitExcludePath(s.projectDir);
    await rm(excludePath, { force: true });
    await mkdir(excludePath, { recursive: true });
    const before = await snapshotTree(s.root, { skip: noGit });
    const { error } = await initRejects(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
    expect(await readdir(excludePath)).toEqual([]);
    expect(await exists(path.join(s.projectDir, '.claude'))).toBe(false);
    expect(await exists(path.join(s.projectDir, '.maestrokit'))).toBe(false);
    expect(await stagingLeft(s.projectDir)).toEqual([]);
    await rm(excludePath, { recursive: true });
    await initIn(s.projectDir);
    expect((await readRecord(s.projectDir)).stack).toEqual({ id: 'flutter', variant: 'app' });
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });
});

// Dart package / Flutter plugin support — Flutter plugins and pure Dart packages get basic support (BR1–BR4)
describe('init in a Flutter plugin / Dart package (Dart package / Flutter plugin support)', () => {
  const pubspecProject = (pubspec: string): Promise<ProjectSetup> =>
    project('no-manifest', { files: { 'pubspec.yaml': pubspec, 'lib/main.dart': MAIN_DART } });
  const withProcess = async (stack: readonly string[]): Promise<string[]> =>
    [...new Set([...(await processSkillNames()), ...stack])].sort();
  const sameBytes = async (file: string, profile: string): Promise<boolean> =>
    (await readFile(file)).equals(await readFile(profile));

  describe('Flutter plugin (AC1)', () => {
    it('AC1: stack { flutter, plugin } in result and install.json; the record matches the schema', async () => {
      const s = await pubspecProject(FLUTTER_PLUGIN_PUBSPEC);
      const { result } = await initIn(s.projectDir);
      expect(result.stack).toEqual({ id: 'flutter', variant: 'plugin' });
      const record = await readRecord(s.projectDir);
      expect(InstallRecordSchema.safeParse(record).success).toBe(true);
      expect(record.stack).toEqual({ id: 'flutter', variant: 'plugin' });
    });

    it('AC1: process skills + dart-core, flutter-testing; not flutter-core', async () => {
      const s = await pubspecProject(FLUTTER_PLUGIN_PUBSPEC);
      await initIn(s.projectDir);
      const skills = await installedSkills(s.projectDir);
      expect(skills).toEqual(await withProcess(PLUGIN_STACK_SKILLS));
      expect(skills).not.toContain('flutter-core');
    });

    it('AC1: .maestrokit/stack.yaml is a byte copy of the Flutter profile', async () => {
      const s = await pubspecProject(FLUTTER_PLUGIN_PUBSPEC);
      await initIn(s.projectDir);
      expect(await sameBytes(path.join(s.projectDir, '.maestrokit', 'stack.yaml'), FLUTTER_PROFILE_PATH)).toBe(true);
    });

    it('AC1: stdout "Stack: Flutter (plugin)"; the plugin warning on stderr only; old "no stack" warnings gone', async () => {
      const s = await pubspecProject(FLUTTER_PLUGIN_PUBSPEC);
      const { out } = await initIn(s.projectDir);
      expect(out.stdout()).toContain('Stack: Flutter (plugin)');
      expect(out.stderr()).toContain(PUBSPEC_WARNINGS.plugin);
      expect(out.stdout()).not.toContain(PUBSPEC_WARNINGS.plugin);
      for (const old of OLD_PUBSPEC_WARNINGS) expect(out.stderr(), old).not.toContain(old);
      expect(out.stderr()).not.toContain('installed without stack skills');
    });

    it('AC1: the exclude block lists the plugin skill folders and git status stays clean', async () => {
      const s = await pubspecProject(FLUTTER_PLUGIN_PUBSPEC);
      await initIn(s.projectDir);
      const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8')).map((l) => l.replace(/^\//, '').replace(/\/$/, ''));
      for (const n of PLUGIN_STACK_SKILLS) expect(block, n).toContain(`.claude/skills/${n}`);
      expect(await gitStatus(s.repoDir)).toEqual([]);
    });
  });

  describe('Flutter app unchanged (AC2)', () => {
    it('AC2: still { flutter, app }, the same 3 stack skills, no warning', async () => {
      const s = await pubspecProject(FLUTTER_APP_PUBSPEC);
      const { out, result } = await initIn(s.projectDir);
      expect(result.stack).toEqual({ id: 'flutter', variant: 'app' });
      expect(out.stdout()).toContain('Stack: Flutter (app)');
      expect(await installedSkills(s.projectDir)).toEqual(await withProcess(FLUTTER_CORE_SKILLS));
      expect(result.warnings).toEqual([]);
      expect(out.stderr()).toBe('');
    });
  });

  describe.each([
    { label: 'a pure Dart pubspec', pubspec: DART_PUBSPEC },
    { label: 'an empty pubspec', pubspec: '' },
  ])('Dart package — $label (AC3)', ({ pubspec }) => {
    it('AC3: stack { dart, package } in result and install.json; the record matches the schema', async () => {
      const s = await pubspecProject(pubspec);
      const { result } = await initIn(s.projectDir);
      expect(result.stack).toEqual({ id: 'dart', variant: 'package' });
      const record = await readRecord(s.projectDir);
      expect(InstallRecordSchema.safeParse(record).success).toBe(true);
      expect(record.stack).toEqual({ id: 'dart', variant: 'package' });
    });

    it('AC3: process skills + dart-core only', async () => {
      const s = await pubspecProject(pubspec);
      await initIn(s.projectDir);
      const skills = await installedSkills(s.projectDir);
      expect(skills).toEqual(await withProcess(DART_STACK_SKILLS));
      for (const n of ['flutter-core', 'flutter-testing']) expect(skills, n).not.toContain(n);
    });

    it('AC3: .maestrokit/stack.yaml is a byte copy of the Dart profile (id: dart)', async () => {
      const s = await pubspecProject(pubspec);
      await initIn(s.projectDir);
      const copy = path.join(s.projectDir, '.maestrokit', 'stack.yaml');
      expect(await sameBytes(copy, DART_PROFILE_PATH)).toBe(true);
      expect((parse(await readFile(copy, 'utf8')) as { id: unknown }).id).toBe('dart');
    });

    it('AC3: stdout "Stack: Dart (package)"; the Dart warning on stderr only; old "no stack" warnings gone', async () => {
      const s = await pubspecProject(pubspec);
      const { out } = await initIn(s.projectDir);
      expect(out.stdout()).toContain('Stack: Dart (package)');
      expect(out.stderr()).toContain(PUBSPEC_WARNINGS.dart);
      expect(out.stdout()).not.toContain(PUBSPEC_WARNINGS.dart);
      expect(out.stderr()).not.toContain(PUBSPEC_WARNINGS.plugin);
      for (const old of OLD_PUBSPEC_WARNINGS) expect(out.stderr(), old).not.toContain(old);
    });
  });

  describe('allowlist (AC4)', () => {
    const rules = async (dir: string): Promise<string[]> => {
      const j = await readJson<{ permissions?: { allow?: string[] } }>(path.join(dir, '.claude', 'settings.local.json'));
      return j.permissions?.allow ?? [];
    };

    it('AC4: Dart package → settings.local.json allows dart analyze, dart test, dart format; no flutter rules', async () => {
      const s = await pubspecProject(DART_PUBSPEC);
      await initIn(s.projectDir);
      const allow = await rules(s.projectDir);
      for (const p of ['dart analyze', 'dart test', 'dart format']) expect(allow, p).toContain(`Bash(${p}:*)`);
      expect(allow.filter((r) => r.includes('flutter'))).toEqual([]);
    });

    it('AC4: Flutter plugin → settings.local.json allows the Flutter rules', async () => {
      const s = await pubspecProject(FLUTTER_PLUGIN_PUBSPEC);
      await initIn(s.projectDir);
      const allow = await rules(s.projectDir);
      for (const p of ['flutter analyze', 'flutter test', 'dart format']) expect(allow, p).toContain(`Bash(${p}:*)`);
    });
  });
});
