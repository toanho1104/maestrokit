import { realpathSync } from 'node:fs';
import { readdir, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { runInit, type InitSummary } from '@maestrokit/core/commands/init.js';
import { runLearnStep, type LearnMode } from '@maestrokit/core/commands/learn-step.js';
import { MaestroError } from '@maestrokit/core/errors.js';
import { gitCommitAll, gitInit } from '../helpers/git.js';
import { createTestIo, type TestIo } from '../helpers/io.js';
import { LEGACY_RN_BARE_SKILLS, LEGACY_RN_COMMANDS, makeLegacyRnInstall } from '../helpers/legacy-install.js';
import { FIXED_NOW, setupProject, testPackageInfo, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { DART_PUBSPEC, FLUTTER_PLUGIN_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { exists, listTree, makeTempDir, readJson, removeDir, snapshotTree, type FixtureName } from '../helpers/temp.js';
import { updateIn } from '../helpers/update.js';

// init: git required, no stack detection, learn step (AC1–AC6, AC9).

let savedCeiling: string | undefined;
beforeAll(() => {
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = realpathSync(os.tmpdir()); // no git repo above the temp dirs (no-git cases)
});
afterAll(() => {
  if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
  else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
});

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(fixture: FixtureName, options: SetupOptions = {}): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}

type Agent = 'claude' | 'codex';
interface Run {
  readonly result: InitSummary;
  readonly out: TestIo;
}
/** runInit in-process, non-TTY; `learn` undefined = no flag. */
async function init(dir: string, o: { learn?: LearnMode; agents?: Agent[] } = {}): Promise<Run> {
  const out = createTestIo(dir);
  const result = await runInit({
    cwd: dir,
    io: out.io,
    signal: new AbortController().signal,
    pkg: await testPackageInfo(),
    now: () => FIXED_NOW,
    agents: o.agents ?? ['claude'],
    ...(o.learn === undefined ? {} : { learn: o.learn }),
  });
  return { result, out };
}
async function initError(dir: string): Promise<unknown> {
  try {
    await init(dir);
  } catch (error) {
    return error;
  }
  throw new Error('expected runInit to reject, but it resolved');
}

const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').trimEnd().split('\n');
const lastLines = (text: string, n: number): string => lines(text).slice(-n).join('\n');
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const skillDirs = async (dir: string, rel = '.claude/skills'): Promise<string[]> =>
  (await exists(abs(dir, rel))) ? (await readdir(abs(dir, rel))).sort() : [];
interface InstallJson {
  stack: unknown;
  skills?: string[];
  files: { path: string; sha256: string }[];
}
const record = (dir: string): Promise<InstallJson> => readJson<InstallJson>(abs(dir, '.maestrokit/install.json'));
const noGit = (rel: string): boolean => rel.split('/').includes('.git');
const MAP_JSON = '.maestrokit/knowledge/map/files.json';
const CODE_MAP_DIR = '.maestrokit/knowledge/code-map';

describe('init needs a git repository (AC1, BR1)', () => {
  it('AC1: no git → NOT_A_GIT_REPO (exit 1) "maestrokit needs a git repository … git init", nothing written, no .git created', async () => {
    const s = await project('bare', { git: false });
    const before = await snapshotTree(s.root, { skip: noGit });
    const error = await initError(s.projectDir);
    expect(error).toBeInstanceOf(MaestroError);
    expect((error as MaestroError).code).toBe('NOT_A_GIT_REPO');
    expect((error as MaestroError).exitCode).toBe(1);
    expect((error as MaestroError).message).toMatch(/maestrokit needs a git repository/);
    expect((error as MaestroError).message).toContain('git init');
    expect(await snapshotTree(s.root, { skip: noGit })).toEqual(before);
    expect(await exists(path.join(s.repoDir, '.git'))).toBe(false);
  });

  it.each([['no-manifest'], ['node-only']] as const)('AC1: git repo, %s (no React Native, no package.json for no-manifest) → installed, no warning', async (fixture) => {
    const s = await project(fixture);
    const { out } = await init(s.projectDir);
    expect(out.stderr()).toBe('');
    expect(await exists(abs(s.projectDir, '.maestrokit/install.json'))).toBe(true);
  });

  it('AC1: an empty git repo (no file at all) → installed, no warning', async () => {
    const root = await makeTempDir();
    cleanup.push(root);
    const dir = path.join(root, 'empty');
    await mkdir(dir);
    await gitInit(dir);
    const { out } = await init(dir);
    expect(out.stderr()).toBe('');
    expect(await exists(abs(dir, '.maestrokit/install.json'))).toBe(true);
  });
});

describe('init reads no stack profile (AC2, BR2)', () => {
  it('AC2: RN app → no .maestrokit/stack.yaml; .maestrokit/ holds config.yml, install.json and steps/ only', async () => {
    const s = await project('bare');
    await init(s.projectDir);
    expect(await exists(abs(s.projectDir, '.maestrokit/stack.yaml'))).toBe(false);
    const top = (await listTree(abs(s.projectDir, '.maestrokit'))).map((r) => r.split('/')[0]);
    expect([...new Set(top)].sort()).toEqual(['config.yml', 'install.json', 'steps']);
  });

  it('AC2: RN app → summary without a "Stack:" line', async () => {
    const s = await project('expo');
    const { out } = await init(s.projectDir);
    expect(out.stdout()).not.toContain('Stack:');
    expect(out.all()).not.toMatch(/react native \((bare|expo)\)/i);
  });

  it('AC2: RN app → no ts-core / rn-core (no stack skill from a profile), record without skills', async () => {
    const s = await project('expo');
    await init(s.projectDir);
    expect(await skillDirs(s.projectDir)).toEqual([]);
    expect((await record(s.projectDir)).skills ?? []).toEqual([]);
  });

  it('AC2: RN app → config.yml has no commands: (keepSpecs, language, testerModel only)', async () => {
    const s = await project('bare');
    await init(s.projectDir);
    const config = parse(await readFile(abs(s.projectDir, '.maestrokit/config.yml'), 'utf8')) as Record<string, unknown>;
    expect(config).not.toHaveProperty('commands');
    expect(config).toEqual({ keepSpecs: 0, language: 'auto', testerModel: 'inherit' });
  });

  it('AC2: RN app → record stack: null', async () => {
    const s = await project('expo');
    await init(s.projectDir);
    expect((await record(s.projectDir)).stack).toBeNull();
  });

  it.each([
    ['Flutter plugin', FLUTTER_PLUGIN_PUBSPEC],
    ['Dart package', DART_PUBSPEC],
  ])('AC2: %s → no "basic support" warning, no stack.yaml, stack null', async (_name, pubspec) => {
    const s = await project('no-manifest', { files: { 'pubspec.yaml': pubspec, 'lib/main.dart': MAIN_DART } });
    const { out } = await init(s.projectDir);
    expect(out.stderr()).toBe('');
    expect(await exists(abs(s.projectDir, '.maestrokit/stack.yaml'))).toBe(false);
    expect((await record(s.projectDir)).stack).toBeNull();
  });
});

describe('learn step: skip (AC3, BR3)', () => {
  it('AC3: no --learn, not a TTY → skip: no code map; Done line kept; the last lines name `maestrokit detect` and /mk-learn-shallow', async () => {
    const s = await project('bare');
    const { out } = await init(s.projectDir);
    expect(await exists(abs(s.projectDir, MAP_JSON))).toBe(false);
    expect(await exists(abs(s.projectDir, CODE_MAP_DIR))).toBe(false);
    expect(out.stdout()).toContain('Done. Type `/mk-feat <description>` to start.');
    const tail = lastLines(out.stdout(), 2);
    expect(tail).toContain('maestrokit detect');
    expect(tail).toContain('/mk-learn-shallow');
    expect(await skillDirs(s.projectDir)).toEqual([]);
  });

  it('AC3: --learn skip with Codex → the hint names $mk-learn-shallow, never /mk-learn', async () => {
    const s = await project('bare');
    const { out } = await init(s.projectDir, { learn: 'skip', agents: ['codex'] });
    expect(await exists(abs(s.projectDir, MAP_JSON))).toBe(false);
    const tail = lastLines(out.stdout(), 2);
    expect(tail).toContain('maestrokit detect');
    expect(tail).toContain('$mk-learn-shallow');
    expect(out.stdout()).not.toContain('/mk-learn');
  });
});

describe('learn step: deep / shallow (AC4, BR4)', () => {
  it('AC4: --learn shallow on an RN app → code map written (files.json + md per folder)', async () => {
    const s = await project('bare');
    await init(s.projectDir, { learn: 'shallow' });
    expect(await exists(abs(s.projectDir, MAP_JSON))).toBe(true);
    const md = (await listTree(abs(s.projectDir, CODE_MAP_DIR))).filter((f) => f.endsWith('.md'));
    expect(md.length).toBeGreaterThan(0);
  });

  it('AC4: --learn shallow, not a TTY → every suggested skill (ts-core, rn-core, rn-testing) installed and recorded; last line /mk-learn-shallow', async () => {
    const s = await project('bare');
    const { out } = await init(s.projectDir, { learn: 'shallow' });
    const installed = await skillDirs(s.projectDir);
    for (const n of ['ts-core', 'rn-core', 'rn-testing']) expect(installed, n).toContain(n);
    expect((await record(s.projectDir)).skills).toEqual(installed);
    expect(lines(out.stdout()).at(-1)).toContain('/mk-learn-shallow');
  });

  it('AC4: --learn deep on an Expo app → expo-core installed; last line /mk-learn-deep', async () => {
    const s = await project('expo');
    const { out } = await init(s.projectDir, { learn: 'deep' });
    expect(await skillDirs(s.projectDir)).toContain('expo-core');
    expect(lines(out.stdout()).at(-1)).toContain('/mk-learn-deep');
    expect(out.stdout()).not.toContain('/mk-learn-shallow');
  });

  it('AC4: Codex, --learn shallow → .agents/skills/rn-core/; last line $mk-learn-shallow, no /mk-learn', async () => {
    const s = await project('bare');
    const { out } = await init(s.projectDir, { learn: 'shallow', agents: ['codex'] });
    expect(await skillDirs(s.projectDir, '.agents/skills')).toContain('rn-core');
    expect(await exists(abs(s.projectDir, '.claude'))).toBe(false);
    expect(lines(out.stdout()).at(-1)).toContain('$mk-learn-shallow');
    expect(out.stdout()).not.toContain('/mk-learn');
  });

  it('AC4: both agents, --learn shallow → the last two lines: /mk-learn-shallow and $mk-learn-shallow', async () => {
    const s = await project('bare');
    const { out } = await init(s.projectDir, { learn: 'shallow', agents: ['claude', 'codex'] });
    const tail = lines(out.stdout()).slice(-2);
    expect(tail.some((l) => l.includes('/mk-learn-shallow'))).toBe(true);
    expect(tail.some((l) => l.includes('$mk-learn-shallow'))).toBe(true);
  });
});

describe('learn step failure (AC5, BR4)', () => {
  async function installed(): Promise<ProjectSetup> {
    const s = await project('bare');
    await init(s.projectDir, { learn: 'skip' });
    // the code map cannot be written: its folder is a file
    await rm(abs(s.projectDir, '.maestrokit/knowledge'), { recursive: true, force: true });
    await writeFile(abs(s.projectDir, '.maestrokit/knowledge'), 'not a folder\n');
    return s;
  }
  const learn = async (s: ProjectSetup, mode: LearnMode): Promise<TestIo> => {
    const out = createTestIo(s.projectDir);
    await runLearnStep({ cwd: s.projectDir, io: out.io, signal: new AbortController().signal, pkg: await testPackageInfo(), agents: ['claude'], mode });
    return out;
  };

  it('AC5: map error on shallow → resolves (exit 0), warning "learn step failed: …" + the manual command; install kept', async () => {
    const s = await installed();
    const recordBefore = await readFile(abs(s.projectDir, '.maestrokit/install.json'), 'utf8');
    const out = await learn(s, 'shallow');
    expect(out.stderr()).toContain('learn step failed:');
    expect(out.all()).toContain('Run maestrokit detect, then type `/mk-learn-shallow`'); // Changed for learn hint dedupe: the command in backticks, as the skip hint
    expect(await readFile(abs(s.projectDir, '.maestrokit/install.json'), 'utf8')).toBe(recordBefore);
    expect(await exists(abs(s.projectDir, '.claude/commands/mk-feat.md'))).toBe(true);
  });

  it('AC5: map error on deep → the manual command names /mk-learn-deep', async () => {
    const s = await installed();
    const out = await learn(s, 'deep');
    expect(out.stderr()).toContain('learn step failed:');
    expect(out.all()).toContain('Run maestrokit detect, then type `/mk-learn-deep`'); // Changed for learn hint dedupe: the command in backticks, as the skip hint
  });
});

describe('update from an install made with a stack profile (AC6, BR5)', () => {
  async function legacy(): Promise<ProjectSetup> {
    const s = await project('bare');
    await makeLegacyRnInstall(s.projectDir);
    await gitCommitAll(s.repoDir, 'legacy install state');
    return s;
  }

  it('AC6: the stack skills stay on disk and move into record skills; record stack null', async () => {
    const s = await legacy();
    const { result } = await updateIn(s.projectDir);
    expect(result.upToDate).toBe(false);
    for (const n of LEGACY_RN_BARE_SKILLS) expect(await exists(abs(s.projectDir, `.claude/skills/${n}/SKILL.md`)), n).toBe(true);
    const r = await record(s.projectDir);
    expect(r.skills).toEqual([...LEGACY_RN_BARE_SKILLS]);
    expect(r.stack).toBeNull();
  });

  it('AC6: an unchanged .maestrokit/stack.yaml is removed (and leaves the record)', async () => {
    const s = await legacy();
    await updateIn(s.projectDir);
    expect(await exists(abs(s.projectDir, '.maestrokit/stack.yaml'))).toBe(false);
    expect((await record(s.projectDir)).files.map((f) => f.path)).not.toContain('.maestrokit/stack.yaml');
  });

  it('AC6: a .maestrokit/stack.yaml the user changed is kept', async () => {
    const s = await legacy();
    await writeFile(abs(s.projectDir, '.maestrokit/stack.yaml'), 'id: mine\n');
    await updateIn(s.projectDir);
    expect(await readFile(abs(s.projectDir, '.maestrokit/stack.yaml'), 'utf8')).toBe('id: mine\n');
  });

  it('AC6: config.yml commands: are left byte for byte', async () => {
    const s = await legacy();
    const before = await readFile(abs(s.projectDir, '.maestrokit/config.yml'), 'utf8');
    await updateIn(s.projectDir);
    const after = await readFile(abs(s.projectDir, '.maestrokit/config.yml'), 'utf8');
    expect(after).toBe(before);
    expect((parse(after) as { commands?: unknown }).commands).toEqual(LEGACY_RN_COMMANDS);
  });

  it('AC6: update prints no "Stack:" line', async () => {
    const s = await legacy();
    const { out } = await updateIn(s.projectDir);
    expect(out.stdout()).not.toContain('Stack:');
  });

  it('AC6: a second update → "Already up to date"', async () => {
    const s = await legacy();
    await updateIn(s.projectDir);
    const { result, out } = await updateIn(s.projectDir);
    expect(result.upToDate).toBe(true);
    expect(out.stdout()).toContain('Already up to date');
  });
});

describe('measure (AC9)', () => {
  /** Files and bytes under .claude/ and .maestrokit/ (the knowledge tree included). */
  async function size(dir: string): Promise<{ files: number; bytes: number }> {
    let files = 0;
    let bytes = 0;
    for (const top of ['.claude', '.maestrokit']) {
      for (const rel of await listTree(abs(dir, top))) {
        if (rel.endsWith('/')) continue;
        files += 1;
        bytes += (await readFile(path.join(abs(dir, top), ...rel.split('/')))).length;
      }
    }
    return { files, bytes };
  }

  // Before (base 6184f78, RN bare): 31 files, 80484 bytes (rn-core, rn-testing, ts-core) — see test-report.md.
  it('AC9: RN bare — Skip installs no stack skill and less than Shallow (skills + code map)', async () => {
    const skip = await project('bare');
    await init(skip.projectDir, { learn: 'skip' });
    const shallow = await project('bare');
    await init(shallow.projectDir, { learn: 'shallow' });
    const a = await size(skip.projectDir);
    const b = await size(shallow.projectDir);
    expect(await skillDirs(skip.projectDir)).toEqual([]);
    expect(a.files).toBeLessThan(b.files);
    expect(a.bytes).toBeLessThan(b.bytes);
  });
});
