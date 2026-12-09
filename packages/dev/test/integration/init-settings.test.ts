import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { InstallRecordSchema } from '@maestrokit/core/schemas/record.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { initIn, setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { FLUTTER_APP_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { exists, readJson, removeDir, type FixtureName } from '../helpers/temp.js';

// init allowlist — init merges safe-command rules into .claude/settings.local.json (BR1–BR8)

const SETTINGS_REL = '.claude/settings.local.json';
const ALWAYS = [
  'Bash(npx maestrokit:*)',
  'Bash(git status:*)',
  'Bash(git diff:*)',
  'Bash(git log:*)',
  'Bash(git show:*)',
  'Bash(git ls-files:*)',
  // Changed for fix flow-allow-rules (AC1): the read-only commands the flows name
  'Bash(git hash-object:*)',
  'Bash(git rev-parse:*)',
  'Bash(tail:*)',
  'Bash(grep:*)',
];
// Changed for git-required init (BR2): init seeds no command into config.yml and reads no stack profile, so every project gets
// the always rules only (plus `<manager> run <name>` for existing scripts — the fixtures here have none). The RN / Flutter
// rule lists (seeded `npx tsc`, `npx jest`; `flutter analyze`, `flutter test`, `dart format`) were removed.
const INVALID_WARNING = '.claude/settings.local.json is not valid — no command rules added';
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const summaryLine = (n: number): string => `  ${n} command rule${n === 1 ? '' : 's'} added to .claude/settings.local.json`;
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n');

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
const flutterProject = (options: SetupOptions = {}): Promise<ProjectSetup> =>
  project('no-manifest', { ...options, files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC, 'lib/main.dart': MAIN_DART, ...options.files } });
const settingsPath = (dir: string): string => path.join(dir, '.claude', 'settings.local.json');
const readSettings = (dir: string): Promise<unknown> => readJson(settingsPath(dir));

interface SettingsRecord { path: string; created: boolean; added: string[] }
interface RecordJson {
  settings?: SettingsRecord | null;
  files: { path: string }[];
  excludeEntries: string[] | null;
}
const readRecord = (dir: string): Promise<RecordJson> => readJson<RecordJson>(path.join(dir, '.maestrokit', 'install.json'));

function excludeBlock(text: string): string[] {
  const all = text.replace(/\r\n/g, '\n').split('\n');
  const start = all.findIndex((l) => l.startsWith('# >>> maestrokit'));
  const end = all.findIndex((l) => l.startsWith('# <<< maestrokit'));
  if (start < 0 || end < start) throw new Error(`no maestrokit block in:\n${text}`);
  return all.slice(start + 1, end).filter((l) => l.trim() !== '');
}

describe('init settings file — rules per stack (AC1, AC2, BR1–BR3)', () => {
  it('AC1: RN Expo project without the file → created with the always rules only (no seeded command), valid JSON, 2-space indent + newline', async () => {
    const s = await project('expo');
    await initIn(s.projectDir);
    const text = await readFile(settingsPath(s.projectDir), 'utf8');
    const expected = { permissions: { allow: ALWAYS } };
    expect(JSON.parse(text)).toEqual(expected);
    expect(text).toBe(json(expected));
  });

  it('AC1: the shared .claude/settings.json is not created (BR1)', async () => {
    const s = await project('expo');
    await initIn(s.projectDir);
    expect(await exists(path.join(s.projectDir, '.claude', 'settings.json'))).toBe(false);
  });

  it('AC1: an existing .claude/settings.json is left byte for byte (BR1)', async () => {
    const shared = '{ "permissions": { "allow": [] } }\n';
    const s = await project('bare', { files: { '.claude/settings.json': shared } });
    await initIn(s.projectDir);
    expect(await readFile(path.join(s.projectDir, '.claude', 'settings.json'), 'utf8')).toBe(shared);
    expect(await readSettings(s.projectDir)).toEqual({ permissions: { allow: ALWAYS } });
  });

  it('AC2: Flutter project → always rules only (git-required init: no Flutter rule)', async () => {
    const s = await flutterProject();
    await initIn(s.projectDir);
    expect(await readSettings(s.projectDir)).toEqual({ permissions: { allow: ALWAYS } });
  });

  it.each([['node-only'], ['no-manifest']] as const)('AC2: no-stack project (%s) → always rules only', async (fixture) => {
    const s = await project(fixture);
    await initIn(s.projectDir);
    expect(await readSettings(s.projectDir)).toEqual({ permissions: { allow: ALWAYS } });
  });

  // Removed for git-required init (BR1): "no git → the file is still written" — init stops with NOT_A_GIT_REPO (init-git-learn.test.ts AC1).
});

describe('init settings file — merge (AC3, BR3)', () => {
  it('AC3: other keys, a user rule and one of ours → only missing rules appended; the rest unchanged', async () => {
    const existing = {
      env: { FOO: '1' },
      permissions: { allow: ['Bash(make:*)', 'Bash(git diff:*)'], deny: ['Bash(curl:*)'] },
      model: 'sonnet',
    };
    const s = await project('bare', { files: { [SETTINGS_REL]: json(existing) } });
    await initIn(s.projectDir);
    const added = ALWAYS.filter((r) => r !== 'Bash(git diff:*)');
    const text = await readFile(settingsPath(s.projectDir), 'utf8');
    expect(text).toBe(
      json({ ...existing, permissions: { ...existing.permissions, allow: ['Bash(make:*)', 'Bash(git diff:*)', ...added] } }),
    );
  });

  it('AC3: every rule already present → the file stays byte for byte', async () => {
    const before = `{"permissions":{"allow":${JSON.stringify(['Bash(mine:*)', ...ALWAYS])}}}`;
    const s = await project('bare', { files: { [SETTINGS_REL]: before } });
    await initIn(s.projectDir);
    expect(await readFile(settingsPath(s.projectDir), 'utf8')).toBe(before);
  });
});

describe('init settings file — invalid existing file (AC4, BR4)', () => {
  it.each([
    ['not valid JSON', '{ "permissions": { "allow": [ '],
    ['permissions has the wrong type', json({ permissions: ['Bash(x:*)'] })],
    ['allow has the wrong type', json({ permissions: { allow: 'Bash(x:*)' } })],
  ])('AC4: %s → file unchanged, warning on stderr, init succeeds, settings: null', async (_label, text) => {
    const s = await project('bare', { files: { [SETTINGS_REL]: text } });
    const { out } = await initIn(s.projectDir);
    expect(await readFile(settingsPath(s.projectDir), 'utf8')).toBe(text);
    expect(out.stderr()).toContain(INVALID_WARNING);
    expect(out.stdout()).not.toContain(INVALID_WARNING);
    const record = await readRecord(s.projectDir);
    expect(record.settings).toBeNull();
    expect(InstallRecordSchema.safeParse(record).success).toBe(true);
    expect(await exists(path.join(s.projectDir, '.maestrokit', 'install.json'))).toBe(true);
  });
});

describe('init settings file — path is a folder (AC4, BR4, step 5 F5)', () => {
  it('AC4: .claude/settings.local.json is a folder → left alone, warning on stderr, init succeeds, settings: null', async () => {
    const s = await project('bare', { files: { [`${SETTINGS_REL}/keep.txt`]: 'x\n' } });
    const { out } = await initIn(s.projectDir);
    expect(await readFile(path.join(settingsPath(s.projectDir), 'keep.txt'), 'utf8')).toBe('x\n');
    expect(out.stderr()).toContain(INVALID_WARNING);
    expect((await readRecord(s.projectDir)).settings).toBeNull();
  });
});

describe('init install record (AC5, BR5)', () => {
  it('AC5: created file → settings { path, created: true, added = every rule in order }; schema parses', async () => {
    const s = await project('expo');
    await initIn(s.projectDir);
    const record = await readRecord(s.projectDir);
    expect(record.settings).toEqual({ path: SETTINGS_REL, created: true, added: ALWAYS });
    expect(InstallRecordSchema.safeParse(record).success).toBe(true);
  });

  it('AC5: merged file → created: false, added = only the rules this run added', async () => {
    const s = await project('bare', { files: { [SETTINGS_REL]: json({ permissions: { allow: ['Bash(git log:*)', 'Bash(x:*)'] } }) } });
    await initIn(s.projectDir);
    const record = await readRecord(s.projectDir);
    expect(record.settings).toEqual({
      path: SETTINGS_REL,
      created: false,
      added: ALWAYS.filter((r) => r !== 'Bash(git log:*)'),
    });
    expect(InstallRecordSchema.safeParse(record).success).toBe(true);
  });

  it('AC5: every rule already present → settings { path, created: false, added: [] } (coordinator decision, step 5)', async () => {
    const s = await project('bare', { files: { [SETTINGS_REL]: json({ permissions: { allow: ALWAYS } }) } });
    await initIn(s.projectDir);
    const record = await readRecord(s.projectDir);
    expect(record.settings).toEqual({ path: SETTINGS_REL, created: false, added: [] });
    expect(InstallRecordSchema.safeParse(record).success).toBe(true);
  });

  it('AC5: project in a monorepo subfolder → settings.path stays project-relative', async () => {
    const s = await project('bare', { subdir: 'apps/mobile' });
    await initIn(s.projectDir);
    expect((await readRecord(s.projectDir)).settings?.path).toBe(SETTINGS_REL);
    expect(await exists(settingsPath(s.projectDir))).toBe(true);
  });

  it('AC5: the settings file is not in files (users edit it)', async () => {
    const s = await project('expo');
    await initIn(s.projectDir);
    expect((await readRecord(s.projectDir)).files.map((f) => f.path)).not.toContain(SETTINGS_REL);
  });
});

describe('init exclude block (AC6, BR6)', () => {
  it('AC6: exclude block lists /.claude/settings.local.json, record excludeEntries too; git status clean', async () => {
    const s = await project('expo');
    await initIn(s.projectDir);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    expect(block).toContain(`/${SETTINGS_REL}`);
    expect((await readRecord(s.projectDir)).excludeEntries).toContain(`/${SETTINGS_REL}`);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC6: monorepo subfolder → the entry carries the project prefix; git status clean', async () => {
    const s = await project('bare', { subdir: 'apps/mobile' });
    await initIn(s.projectDir);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    expect(block).toContain(`/apps/mobile/${SETTINGS_REL}`);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC6: Flutter project → git status clean after init', async () => {
    const s = await flutterProject();
    await initIn(s.projectDir);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC6: the settings file was there before (merged) → still listed, git status clean', async () => {
    const s = await project('bare', {
      files: { [SETTINGS_REL]: json({ permissions: { allow: ['Bash(x:*)'] } }) },
      commit: false,
    });
    await initIn(s.projectDir);
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    expect(block).toContain(`/${SETTINGS_REL}`);
    expect(await gitStatus(s.repoDir)).not.toContainEqual(expect.stringContaining('settings.local.json'));
  });
});

describe('init summary line (AC8, BR8)', () => {
  it('AC8: created → "  N command rules added to .claude/settings.local.json" on stdout, before the Done line', async () => {
    const s = await project('expo');
    const { out } = await initIn(s.projectDir);
    const all = lines(out.stdout());
    const line = summaryLine(ALWAYS.length); // Changed for git-required init: always rules only (10 since fix flow-allow-rules)
    expect(all).toContain(line);
    expect(all.indexOf(line)).toBeLessThan(all.indexOf('Done. Type `/mk-feat <description>` to start.'));
  });

  it('AC8: one rule added → singular "  1 command rule added to .claude/settings.local.json"', async () => {
    const present = ALWAYS.filter((r) => r !== 'Bash(git log:*)');
    const s = await project('bare', { files: { [SETTINGS_REL]: json({ permissions: { allow: present } }) } });
    const { out } = await initIn(s.projectDir);
    expect(lines(out.stdout())).toContain('  1 command rule added to .claude/settings.local.json');
    expect(out.stdout()).not.toContain('1 command rules');
  });

  it('AC8: nothing added (all present) → no command-rules line at all', async () => {
    const s = await project('bare', { files: { [SETTINGS_REL]: json({ permissions: { allow: ALWAYS } }) } });
    const { out } = await initIn(s.projectDir);
    expect(out.all()).not.toMatch(/command rules? added/);
  });

  it('AC8: invalid file (skipped) → no command-rules line', async () => {
    const s = await project('bare', { files: { [SETTINGS_REL]: '{ nope' } });
    const { out } = await initIn(s.projectDir);
    expect(out.stdout()).not.toMatch(/command rules? added/);
  });
});
