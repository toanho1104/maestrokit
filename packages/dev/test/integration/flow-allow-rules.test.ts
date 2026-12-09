import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { alwaysAllow, allowRules } from '@maestrokit/core/claude-settings.js';
import { CODEX_RULES_REL, initAgents, prefixRulePatterns } from '../helpers/codex.js';
import { gitCommitAll, gitExcludePath, gitStatus } from '../helpers/git.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { editManifest, readJson, removeDir, type FixtureName } from '../helpers/temp.js';
import { initWith, projectState, readRecord, uninstallIn, updateIn } from '../helpers/update.js';
import { maestrokit } from '../../src/edition.js';

// fix flow-allow-rules — the read-only commands the flows name (git hash-object, git rev-parse, `| tail`, grep)
// must be allowed by init / update, so the flows do not stop for approval (bug.md AC1–AC5).

const SETTINGS_REL = '.claude/settings.local.json';
/** The always rules before the fix, in order. */
const EARLIER_ALWAYS = ['npx maestrokit', 'git status', 'git diff', 'git log', 'git show', 'git ls-files'];
/** The flow commands the fix adds, in order. */
const FLOW_PREFIXES = ['git hash-object', 'git rev-parse', 'tail', 'grep'];
const rule = (p: string): string => `Bash(${p}:*)`;
const FLOW_RULES = FLOW_PREFIXES.map(rule);
const USER_RULE = 'Bash(make:*)';

interface Settings { permissions: { allow: string[] } }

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
/** A committed project with a package.json `test` script (a project command after the always rules). */
async function projectWithTestScript(): Promise<ProjectSetup> {
  const s = await project('bare');
  await editManifest(s.projectDir, (m) => {
    m.scripts = { test: 'jest' };
  });
  await gitCommitAll(s.repoDir, 'add test script');
  return s;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const readAllow = async (dir: string): Promise<string[]> => (await readJson<Settings>(abs(dir, SETTINGS_REL))).permissions.allow;
const lines = (t: string): string[] => t.replace(/\r\n/g, '\n').split('\n');
const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

/** Turns a fresh install into one an older version made: the flow rules are not in the settings file nor in the record. */
async function makeOlderInstall(dir: string): Promise<void> {
  const settings = await readJson<Settings>(abs(dir, SETTINGS_REL));
  settings.permissions.allow = settings.permissions.allow.filter((r) => !FLOW_RULES.includes(r));
  await writeFile(abs(dir, SETTINGS_REL), json(settings));
  const recordPath = abs(dir, '.maestrokit/install.json');
  const record = JSON.parse(await readFile(recordPath, 'utf8')) as { settings?: { added: string[] } | null };
  if (record.settings) record.settings.added = record.settings.added.filter((r) => !FLOW_RULES.includes(r));
  await writeFile(recordPath, json(record));
}

describe('init --agent claude: flow allow rules (AC1)', () => {
  it('AC1: allowRules → the earlier always rules, then the four flow rules, then the project commands', () => {
    const rules = allowRules({ test: 'npx jest' }, ['test'], 'npm', maestrokit.name);
    expect(rules.slice(0, EARLIER_ALWAYS.length + FLOW_RULES.length)).toEqual([...EARLIER_ALWAYS.map(rule), ...FLOW_RULES]);
    expect(rules.slice(EARLIER_ALWAYS.length + FLOW_RULES.length).sort()).toEqual(
      ['Bash(npx jest:*)', 'Bash(npm run test:*)', 'Bash(npm test:*)'].sort(),
    );
  });

  it('AC1: init in a project with a test script → settings.local.json allow is always + flow rules + project commands, in that order', async () => {
    const s = await projectWithTestScript();
    await initWith(s.projectDir);
    const allow = await readAllow(s.projectDir);
    const n = EARLIER_ALWAYS.length + FLOW_RULES.length;
    expect(allow.slice(0, n)).toEqual([...EARLIER_ALWAYS.map(rule), ...FLOW_RULES]);
    expect(allow.slice(n).sort()).toEqual(['Bash(npm run test:*)', 'Bash(npm test:*)'].sort());
    expect((await readRecord(s.projectDir)).settings?.added).toEqual(expect.arrayContaining(FLOW_RULES));
  });

  it('AC1: an existing settings file with user rules → the flow rules are merged after them, user rules kept', async () => {
    const s = await project('bare', { files: { [SETTINGS_REL]: json({ permissions: { allow: [USER_RULE] } }) } });
    await initWith(s.projectDir);
    const allow = await readAllow(s.projectDir);
    expect(allow[0]).toBe(USER_RULE);
    expect(allow).toEqual(expect.arrayContaining(FLOW_RULES));
  });
});

describe('init --agent codex: flow prefix rules (AC2)', () => {
  it('AC2: .codex/rules/maestrokit.rules has a prefix_rule for git hash-object, git rev-parse, tail and grep', async () => {
    const s = await project('bare');
    await initAgents(s.projectDir, ['codex']);
    const patterns = prefixRulePatterns(await readFile(abs(s.projectDir, CODEX_RULES_REL), 'utf8'));
    expect(patterns).toEqual(expect.arrayContaining([['git', 'hash-object'], ['git', 'rev-parse'], ['tail'], ['grep']]));
  });
});

describe('init --agent antigravity|cursor: printed allow line (AC3)', () => {
  it.each([['antigravity'], ['cursor']] as const)('AC3: %s → the printed allow line lists the four flow commands', async (agent) => {
    const s = await project('bare');
    const { out } = await initAgents(s.projectDir, [agent]);
    const allowLines = lines(out.all()).filter((l) => EARLIER_ALWAYS.every((p) => l.includes(p)));
    expect(allowLines, out.all()).toHaveLength(1);
    for (const p of FLOW_PREFIXES) expect(allowLines[0], p).toContain(p);
  });
});

describe('update / uninstall from an older install (AC4)', () => {
  it('AC4: update adds the flow rules to settings.local.json, keeps the user rule, records them', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    await makeOlderInstall(s.projectDir);
    const settings = await readJson<Settings>(abs(s.projectDir, SETTINGS_REL));
    settings.permissions.allow.push(USER_RULE);
    await writeFile(abs(s.projectDir, SETTINGS_REL), json(settings));
    await updateIn(s.projectDir);
    const allow = await readAllow(s.projectDir);
    expect(allow).toEqual(expect.arrayContaining([...FLOW_RULES, USER_RULE]));
    for (const r of FLOW_RULES) expect(allow.filter((x) => x === r), r).toHaveLength(1);
    expect((await readRecord(s.projectDir)).settings?.added).toEqual(expect.arrayContaining(FLOW_RULES));
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC4: init (old) → update → uninstall leaves the tree and the exclude file as before init', async () => {
    const s = await project('bare');
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initWith(s.projectDir);
    await makeOlderInstall(s.projectDir);
    await updateIn(s.projectDir);
    expect(await readAllow(s.projectDir)).toEqual(expect.arrayContaining(FLOW_RULES));
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC4: a user settings file before init → after old init, update, uninstall only the user rules are left', async () => {
    const userSettings = { permissions: { allow: [USER_RULE, 'Bash(git status:*)'] } };
    const s = await project('bare', { files: { [SETTINGS_REL]: json(userSettings) } });
    await initWith(s.projectDir);
    await makeOlderInstall(s.projectDir);
    await updateIn(s.projectDir);
    expect(await readAllow(s.projectDir)).toEqual(expect.arrayContaining(FLOW_RULES));
    await uninstallIn(s.projectDir, { yes: true });
    expect(await readJson(abs(s.projectDir, SETTINGS_REL))).toEqual(userSettings);
  });
});

describe('no unsafe command is allowed (AC5)', () => {
  /** Commands that write files or the git history: no always rule may match any of them. */
  const UNSAFE = ['mkdir -p x', 'sed -i s/a/b/ f', 'git stash', 'git checkout -- f', 'git restore f', 'git clean -fd', 'git commit -m x'];
  /** Claude Code `Bash(<prefix>:*)` matches a command that starts with the prefix as a word. */
  const matches = (r: string, command: string): boolean => {
    const prefix = /^Bash\((.*):\*\)$/.exec(r)?.[1];
    return prefix !== undefined && (command === prefix || command.startsWith(`${prefix} `));
  };

  it.each(UNSAFE)('AC5: no always rule allows %j', (command) => {
    expect(alwaysAllow(maestrokit.name).filter((r) => matches(r, command))).toEqual([]);
  });
});
