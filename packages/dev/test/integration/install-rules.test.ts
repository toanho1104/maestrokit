import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { sourceSkills } from '../helpers/content.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { initIn, initRejects, setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { INSTALLED_SKILL_KEYS, skillMdParts } from '../helpers/skill-md.js';
import { fakeStack } from '../helpers/steps.js';
import { exists, listTree, removeDir, REPO_ROOT, sha256Hex, writeText, type FixtureName } from '../helpers/temp.js';
import {
  addSkills, excludeBlock, initWith, makeContent, projectState, readRecord, skillMd, uninstallIn, updateIn,
} from '../helpers/update.js';

// Install rules and hidden skills: init / update / uninstall (BR4, BR5, BR6, BR8; AC4, AC5, AC6, AC8).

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
async function content(files: Record<string, string>): Promise<string> {
  const root = await makeContent(files);
  cleanup.push(root);
  return root;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');
const isCode = (e: unknown, code: string): boolean => e instanceof MaestroError && e.code === code;

const RULES = ['.claude/rules/mk-ask.md', '.claude/rules/mk-rules.md'];
const SOURCE: Record<string, string> = { '.claude/rules/mk-ask.md': 'rules/mk-ask.md', '.claude/rules/mk-rules.md': 'rules/mk-rules.md' };

describe('init installs the rules (BR4, AC4)', () => {
  it('AC4: both rules land in .claude/rules/ as byte copies of rules/*.md', async () => {
    const s = await project();
    await initIn(s.projectDir);
    for (const rel of RULES) {
      const installed = await readFile(abs(s.projectDir, rel));
      expect(installed.equals(await readFile(abs(REPO_ROOT, SOURCE[rel] ?? ''))), rel).toBe(true);
    }
  });

  it('AC4: install.json records both rules with the sha256 of the installed file', async () => {
    const s = await project();
    await initIn(s.projectDir);
    const files = (await readRecord(s.projectDir)).files;
    for (const rel of RULES) {
      const entry = files.find((f) => f.path === rel);
      expect(entry, rel).toBeDefined();
      expect(entry?.sha256.replace(/^sha256:/, '')).toBe(sha256Hex(await readFile(abs(s.projectDir, rel))));
    }
  });

  it('AC4: the git exclude block lists each rule file (no trailing slash); git status stays clean', async () => {
    const s = await project();
    await initIn(s.projectDir);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    for (const rel of RULES) expect(block.some((l) => l.endsWith(rel)), rel).toBe(true);
    expect(block.filter((l) => l.includes('.claude/rules') && l.endsWith('/'))).toEqual([]);
    expect((await readRecord(s.projectDir)).excludeEntries).toEqual(block.filter((l) => l.trim() !== ''));
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC4: uninstall --yes removes both rules and the empty .claude/rules/ folder', async () => {
    const s = await project();
    await initIn(s.projectDir);
    for (const rel of RULES) expect(await exists(abs(s.projectDir, rel)), `${rel} installed`).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    for (const rel of RULES) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
    expect(await exists(abs(s.projectDir, '.claude/rules'))).toBe(false);
    expect(excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'))).toEqual([]);
  });

  it("AC4: the user's own rule in .claude/rules/ is kept by init and by uninstall", async () => {
    const s = await project('bare', { files: { '.claude/rules/team.md': '# team rule\n' } });
    await initIn(s.projectDir);
    expect(await text(s.projectDir, '.claude/rules/team.md')).toBe('# team rule\n');
    expect(await listTree(abs(s.projectDir, '.claude/rules'))).toEqual(['mk-ask.md', 'mk-rules.md', 'team.md']);
    await uninstallIn(s.projectDir, { yes: true });
    expect(await text(s.projectDir, '.claude/rules/team.md')).toBe('# team rule\n');
    expect(await listTree(abs(s.projectDir, '.claude/rules'))).toEqual(['team.md']);
  });

  it('AC4: an existing .claude/rules/mk-ask.md → PATH_COLLISION naming it, nothing written', async () => {
    const s = await project('bare', { files: { '.claude/rules/mk-ask.md': 'my own ask rule\n' } });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error } = await initRejects(s.projectDir);
    expect(isCode(error, 'PATH_COLLISION'), String(error)).toBe(true);
    expect((error as MaestroError).paths).toContain('.claude/rules/mk-ask.md');
    expect((error as MaestroError).exitCode).toBe(1);
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await exists(abs(s.projectDir, '.maestrokit'))).toBe(false);
  });
});

// Changed for git-required init (BR2): init installs no stack skill; the skills are added after init (as `skills add` / the
// learn step do) and trimmed the same way.
const RN_SKILLS = ['rn-core', 'rn-testing', 'ts-core'];

describe('init trims installed SKILL.md frontmatter (BR5, AC5)', () => {
  it('AC5: every installed SKILL.md has exactly name, description, version + the two flags; values and body match the source', async () => {
    const s = await project();
    await initIn(s.projectDir);
    await addSkills(s.projectDir, RN_SKILLS);
    const byName = new Map((await sourceSkills()).map((sk) => [sk.name, sk]));
    const installed = RN_SKILLS;
    expect(installed.length).toBeGreaterThan(0);
    for (const name of installed) {
      const src = byName.get(name);
      if (src === undefined) throw new Error(`no source skill ${name}`);
      const source = skillMdParts(await text(REPO_ROOT, `${src.dir}/SKILL.md`));
      const out = skillMdParts(await text(s.projectDir, `.claude/skills/${name}/SKILL.md`));
      expect(out?.keys, name).toEqual(INSTALLED_SKILL_KEYS);
      expect(out?.data['disable-model-invocation'], name).toBe(true);
      expect(out?.data['user-invocable'], name).toBe(false);
      for (const key of ['name', 'description', 'version']) expect(out?.data[key], `${name}.${key}`).toEqual(source?.data[key]);
      expect(out?.body, name).toBe(source?.body);
    }
  });

  it('AC5: the source SKILL.md files keep their full frontmatter', async () => {
    const s = await project();
    await initIn(s.projectDir);
    const mkPlan = skillMdParts(await text(REPO_ROOT, 'shared/mk-plan/SKILL.md'));
    expect(mkPlan?.keys).toContain('kind');
    expect(mkPlan?.keys).not.toContain('disable-model-invocation');
  });

  it('AC5: install.json sha256 of every SKILL.md = sha256 of the installed (trimmed) file', async () => {
    const s = await project();
    await initIn(s.projectDir);
    await addSkills(s.projectDir, RN_SKILLS);
    // Changed for step skills out (BR1): step files under .maestrokit/steps/ are copied as is, not trimmed skills.
    const skillFiles = (await readRecord(s.projectDir)).files.filter((f) => f.path.endsWith('/SKILL.md') && !f.path.startsWith('.maestrokit/'));
    expect(skillFiles.length).toBe(RN_SKILLS.length);
    for (const f of skillFiles) {
      expect(f.sha256.replace(/^sha256:/, ''), f.path).toBe(sha256Hex(await readFile(abs(s.projectDir, f.path))));
    }
  });

  it('AC5: update right after init → "Already up to date", nothing changed', async () => {
    const s = await project();
    await initIn(s.projectDir);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { result, out } = await updateIn(s.projectDir);
    expect(result.upToDate).toBe(true);
    expect(out.stdout()).toContain('Already up to date');
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC5: a CRLF source SKILL.md (Windows checkout) → body kept as is, update right after init is up to date', async () => {
    const crlf = '---\r\nname: alpha\r\ndescription: d\r\nkind: role\r\nversion: 1.0.0\r\n---\r\n# alpha\r\nline\r\n';
    // Changed for step skills out (BR1): trimming applies to skills under .claude/skills/ — stack skills — so alpha is a fake stack skill.
    const root = await content({ 'commands/mk-a.md': '# a\n', ...fakeStack({ 'alpha/SKILL.md': crlf }) });
    const s = await project('node-only');
    await initWith(s.projectDir, { contentRoot: root });
    await addSkills(s.projectDir, ['alpha'], { contentRoot: root });
    const out = await text(s.projectDir, '.claude/skills/alpha/SKILL.md');
    expect(skillMdParts(out)?.keys).toEqual(INSTALLED_SKILL_KEYS);
    expect(out.endsWith('---\n# alpha\r\nline\r\n')).toBe(true);
    const { result } = await updateIn(s.projectDir, { contentRoot: root });
    expect(result.upToDate).toBe(true);
  });

  it('AC5: other files of a skill folder are copied unchanged', async () => {
    const ref = '---\nkind: role\n---\n# a reference with frontmatter\n';
    const root = await content(fakeStack({ 'alpha/SKILL.md': skillMd('alpha'), 'alpha/references/r.md': ref }));
    const s = await project('node-only');
    await initWith(s.projectDir, { contentRoot: root });
    await addSkills(s.projectDir, ['alpha'], { contentRoot: root });
    expect(await text(s.projectDir, '.claude/skills/alpha/references/r.md')).toBe(ref);
  });

  // Changed for git-required init (BR2): the skill is installed when added, so the error comes from the add, not from init.
  it('AC5: a source SKILL.md without frontmatter → adding it fails with PACKAGE_CONTENT_INVALID, nothing written', async () => {
    const root = await content({ 'commands/mk-a.md': '# a\n', ...fakeStack({ 'alpha/SKILL.md': '# alpha, no frontmatter\n' }) });
    const s = await project('node-only');
    await initWith(s.projectDir, { contentRoot: root });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const error = await addSkills(s.projectDir, ['alpha'], { contentRoot: root }).then(
      () => new Error('expected the add to reject'),
      (e: unknown) => e,
    );
    expect(isCode(error, 'PACKAGE_CONTENT_INVALID'), String(error)).toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('init summary counts rules (BR8, AC8)', () => {
  it('AC8: the RN install returns counts.rules = 2 and prints "· 2 rules"', async () => {
    const s = await project();
    const { result, out } = await initIn(s.projectDir);
    expect(result.counts.rules).toBe(2);
    expect(out.stdout()).toMatch(/ · \d+ skills · 2 rules$/m);
  });

  // Changed for git-required init (BR2): init installs no stack skill, so the skill count is 0.
  it('AC8: one rule → singular "1 rule", after the skills', async () => {
    const root = await content({
      'commands/mk-a.md': '# a\n',
      'agents/x/mk-x.md': '# x\n',
      ...fakeStack({ 'beta/SKILL.md': skillMd('beta') }),
      'rules/only.md': '# only\n',
    });
    const s = await project('node-only');
    const { result, out } = await initWith(s.projectDir, { contentRoot: root });
    expect(result.counts.rules).toBe(1);
    expect(out.stdout()).toContain('1 command · 1 agent · 0 skills · 1 rule');
    expect(out.stdout()).not.toContain('1 rules');
  });
});

// An install made before rules were installed: SKILL.md copied with its full frontmatter, mk-rules installed as a skill.
// Changed for step skills out (BR1): a shared/ skill is a step file now, so alpha is a (fake) stack skill and the old
// `.claude/skills/mk-rules/` copy is written into the install by hand (no current content installs it there).
const OLD: Record<string, string> = {
  'commands/mk-a.md': '# a\n',
  ...fakeStack({ 'alpha/SKILL.md': skillMd('alpha', 'same\n') }),
};
const NEW: Record<string, string> = {
  'commands/mk-a.md': '# a\n',
  ...fakeStack({ 'alpha/SKILL.md': skillMd('alpha', 'same\n') }),
  'rules/mk-rules.md': '---\npaths: [".maestrokit/specs/**"]\n---\n# rules\n',
  'rules/mk-ask.md': '# ask\n',
};
const OLD_SKILL = '.claude/skills/mk-rules/SKILL.md';
const OLD_SKILL_TEXT = skillMd('mk-rules', 'R1–R7\n');
const ALPHA_SRC = 'tech/frameworks/fake/alpha/SKILL.md';

/** Init from OLD, then put back the untrimmed SKILL.md files and their source shas, as an older version wrote them. */
async function olderInstall(): Promise<ProjectSetup> {
  const s = await project('node-only');
  const oldRoot = await content(OLD);
  await initWith(s.projectDir, { contentRoot: oldRoot, version: '0.1.0' });
  await addSkills(s.projectDir, ['alpha'], { contentRoot: oldRoot, version: '0.1.0' }); // git-required init: added, not from init
  const recordPath = abs(s.projectDir, '.maestrokit/install.json');
  const record = JSON.parse(await readFile(recordPath, 'utf8')) as { files: { path: string; sha256: string }[]; excludeEntries: string[] | null };
  const alpha = '.claude/skills/alpha/SKILL.md';
  const full = OLD[ALPHA_SRC] ?? '';
  await writeText(abs(s.projectDir, alpha), full);
  const entry = record.files.find((f) => f.path === alpha);
  if (entry === undefined) throw new Error(`no record entry ${alpha}`);
  entry.sha256 = sha256Hex(full);
  await writeText(abs(s.projectDir, OLD_SKILL), OLD_SKILL_TEXT);
  record.files.push({ path: OLD_SKILL, sha256: sha256Hex(OLD_SKILL_TEXT) });
  record.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  record.excludeEntries = [...(record.excludeEntries ?? []), '/.claude/skills/mk-rules/'];
  const excludePath = await gitExcludePath(s.projectDir);
  const ls = (await readFile(excludePath, 'utf8')).split('\n');
  ls.splice(ls.findIndex((l) => l.startsWith('# <<< maestrokit')), 0, '/.claude/skills/mk-rules/');
  await writeFile(excludePath, ls.join('\n'));
  await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  return s;
}

describe('update from an install with the mk-rules skill (BR6, AC6)', () => {
  it('AC6: unchanged .claude/skills/mk-rules/ → removed; both rules added and recorded', async () => {
    const s = await olderInstall();
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(NEW), version: '0.2.0' });
    expect(await exists(abs(s.projectDir, '.claude/skills/mk-rules'))).toBe(false);
    expect(result.removed).toContain(OLD_SKILL);
    for (const rel of RULES) {
      expect(await text(s.projectDir, rel), rel).toBe(NEW[SOURCE[rel] ?? ''] ?? '');
      expect(result.added, rel).toContain(rel);
    }
    const record = await readRecord(s.projectDir);
    expect(record.files.map((f) => f.path)).not.toContain(OLD_SKILL);
    for (const rel of RULES) expect(record.files.find((f) => f.path === rel)?.sha256, rel).toBe(sha256Hex(NEW[SOURCE[rel] ?? ''] ?? ''));
  });

  it('AC6: the exclude block loses the mk-rules skill entry and gains the rule files', async () => {
    const s = await olderInstall();
    await updateIn(s.projectDir, { contentRoot: await content(NEW), version: '0.2.0' });
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    expect(block.filter((l) => l.includes('.claude/skills/mk-rules'))).toEqual([]);
    for (const rel of RULES) expect(block.some((l) => l.endsWith(rel)), rel).toBe(true);
  });

  it('AC6: installed skills get the trimmed frontmatter; the record sha = sha of the new file', async () => {
    const s = await olderInstall();
    await updateIn(s.projectDir, { contentRoot: await content(NEW), version: '0.2.0' });
    const out = await text(s.projectDir, '.claude/skills/alpha/SKILL.md');
    expect(skillMdParts(out)?.keys).toEqual(INSTALLED_SKILL_KEYS);
    expect(skillMdParts(out)?.body).toBe('# alpha\nsame\n');
    const entry = (await readRecord(s.projectDir)).files.find((f) => f.path === '.claude/skills/alpha/SKILL.md');
    expect(entry?.sha256).toBe(sha256Hex(out));
  });

  it('AC6: a second update after that is "Already up to date"', async () => {
    const s = await olderInstall();
    const root = await content(NEW);
    await updateIn(s.projectDir, { contentRoot: root, version: '0.2.0' });
    const { result } = await updateIn(s.projectDir, { contentRoot: root, version: '0.2.0' });
    expect(result.upToDate).toBe(true);
  });

  it('AC6: user-changed .claude/skills/mk-rules/SKILL.md → kept and listed; rules still added', async () => {
    const s = await olderInstall();
    await writeText(abs(s.projectDir, OLD_SKILL), 'my own rules\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(NEW), version: '0.2.0' });
    expect(await text(s.projectDir, OLD_SKILL)).toBe('my own rules\n');
    expect(result.kept).toContain(OLD_SKILL);
    expect(result.removed).not.toContain(OLD_SKILL);
    expect(out.stdout().replace(/\r\n/g, '\n').split('\n')).toContain(`  kept (you changed it): ${OLD_SKILL}`);
    for (const rel of RULES) expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
  });
});

describe('update treats rules like commands (BR4)', () => {
  const V1 = { 'commands/mk-a.md': '# a\n', 'rules/mk-ask.md': '# ask v1\n', 'rules/old.md': '# old\n' };
  const V2 = { 'commands/mk-a.md': '# a\n', 'rules/mk-ask.md': '# ask v2\n' };

  it('AC4: an unchanged rule is replaced; a rule no longer shipped is removed', async () => {
    const s = await project('node-only');
    await initWith(s.projectDir, { contentRoot: await content(V1), version: '0.1.0' });
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(await text(s.projectDir, '.claude/rules/mk-ask.md')).toBe('# ask v2\n');
    expect(await exists(abs(s.projectDir, '.claude/rules/old.md'))).toBe(false);
    expect(result.updated).toContain('.claude/rules/mk-ask.md');
    expect(result.removed).toContain('.claude/rules/old.md');
  });

  it('AC4: a user-changed rule is kept and listed', async () => {
    const s = await project('node-only');
    await initWith(s.projectDir, { contentRoot: await content(V1), version: '0.1.0' });
    await writeText(abs(s.projectDir, '.claude/rules/mk-ask.md'), '# my ask\n');
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(await text(s.projectDir, '.claude/rules/mk-ask.md')).toBe('# my ask\n');
    expect(result.kept).toContain('.claude/rules/mk-ask.md');
  });
});
