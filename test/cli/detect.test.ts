import { realpathSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FLUTTER_APP_FILES, FLUTTER_PLUGIN_FILES, GO_ONLY_FILES, makeMixedRepo, makeRepo, RN_SUGGESTIONS, type DetectRepo,
} from '../helpers/detect-repo.js';
import { runCli, type CliResult } from '../helpers/run-cli.js';
import { exists, removeDir } from '../helpers/temp.js';

// maestrokit detect [--json] and maestrokit skills add <names…> | --suggested (AC1–AC4, AC7–AC9).

const ENV = { GIT_CEILING_DIRECTORIES: realpathSync(os.tmpdir()) };
const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function track(repo: Promise<DetectRepo>): Promise<DetectRepo> {
  const r = await repo;
  cleanup.push(r.root);
  return r;
}
const cli = (args: readonly string[], cwd: string): Promise<CliResult> => runCli(args, { cwd, env: ENV });
const both = (r: CliResult): string => `${r.stdout}\n${r.stderr}`;

interface DetectJson {
  languages: { name: string; files: number; share: number; folders: string[] }[];
  manifests: { path: string; kind: string; dependencies: string[] }[];
  suggestions: { skill: string; reason: string }[];
}
async function detectJson(cwd: string): Promise<DetectJson> {
  const r = await cli(['detect', '--json'], cwd);
  expect(r.exitCode, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as DetectJson;
}
const suggested = async (cwd: string): Promise<string[]> => (await detectJson(cwd)).suggestions.map((s) => s.skill).sort();

async function init(dir: string): Promise<void> {
  const r = await cli(['init', '--agent', 'claude'], dir);
  expect(r.exitCode, r.stderr).toBe(0);
}
// Changed for step skills out (BR4): without stack skills .claude/skills/ may not exist (step skills live in .maestrokit/steps/).
const skillDirs = async (dir: string): Promise<string[]> =>
  (await readdir(path.join(dir, '.claude', 'skills')).catch(() => [] as string[])).sort();

describe('maestrokit detect (CLI)', () => {
  it('AC1: no git → exit 1, tells to run git init, nothing on stdout', async () => {
    const r0 = await track(makeRepo({ 'a.ts': 'export {};\n' }, { git: false }));
    const r = await cli(['detect'], r0.dir);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('git init');
    expect(r.stdout).toBe('');
  });

  it('AC2: prints TypeScript 60 %, Go 30 %, Python 10 % in that order, with their folders', async () => {
    const repo = await track(makeMixedRepo());
    const r = await cli(['detect'], repo.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    const ts = r.stdout.search(/TypeScript\D{0,40}60\s?%/);
    const go = r.stdout.search(/Go\D{0,40}30\s?%/);
    const py = r.stdout.search(/Python\D{0,40}10\s?%/);
    expect([ts, go, py].every((i) => i >= 0), r.stdout).toBe(true);
    expect(ts < go && go < py, r.stdout).toBe(true);
    for (const folder of ['mobile/src', 'backend/internal', 'scripts/tools']) expect(r.stdout).toContain(folder);
    expect(r.stdout).not.toMatch(/Swift|Java\b|Dart/);
  });

  it('AC3: lists mobile/package.json (with react-native, expo) and backend/go.mod', async () => {
    const repo = await track(makeMixedRepo());
    const r = await cli(['detect'], repo.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const text of ['mobile/package.json', 'backend/go.mod', 'react-native', 'expo']) expect(r.stdout).toContain(text);
    expect(r.stdout).not.toContain('node_modules');
  });

  it('AC4: the RN + Go repo suggests ts-core, rn-core, rn-testing, expo-core, eas, expo-upgrade with reasons and prints the skills add command', async () => {
    const repo = await track(makeMixedRepo());
    const json = await detectJson(repo.dir);
    const names = json.suggestions.map((s) => s.skill).sort();
    expect(names).toEqual([...RN_SUGGESTIONS]);
    for (const s of json.suggestions) expect(s.reason.trim(), s.skill).not.toBe('');
    expect(json.suggestions.find((s) => s.skill === 'rn-core')?.reason).toContain('mobile/package.json');
    const text = await cli(['detect'], repo.dir);
    for (const name of RN_SUGGESTIONS) expect(text.stdout).toContain(name);
    expect(text.stdout).toContain('skills add');
  });

  it('AC4: a Flutter app suggests dart-core, flutter-core, flutter-testing (no RN skills)', async () => {
    const repo = await track(makeRepo(FLUTTER_APP_FILES));
    expect(await suggested(repo.dir)).toEqual(['dart-core', 'flutter-core', 'flutter-testing']);
  });

  it('AC4: a Flutter plugin does not suggest flutter-core (still dart-core)', async () => {
    const repo = await track(makeRepo(FLUTTER_PLUGIN_FILES));
    const names = await suggested(repo.dir);
    expect(names).not.toContain('flutter-core');
    expect(names).toContain('dart-core');
  });

  it('AC4: a Go-only repo suggests nothing and says so', async () => {
    const repo = await track(makeRepo(GO_ONLY_FILES));
    expect(await suggested(repo.dir)).toEqual([]);
    const r = await cli(['detect'], repo.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(both(r)).toMatch(/\bno\b[^\n]*suggest|nothing to suggest|no (stack )?skills? (match|to suggest)/i);
  });

  it('AC9: --json prints one JSON object (languages, manifests, suggestions) and nothing else on stdout', async () => {
    const repo = await track(makeMixedRepo());
    const r = await cli(['detect', '--json'], repo.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    const json = JSON.parse(r.stdout) as DetectJson;
    for (const key of ['languages', 'manifests', 'suggestions'] as const) expect(Array.isArray(json[key]), key).toBe(true);
    expect(json.languages.map((l) => l.name)).toEqual(['TypeScript', 'Go', 'Python']);
    expect(json.manifests.map((m) => m.path).sort()).toEqual(['backend/go.mod', 'mobile/package.json']);
  });

  it('AC9: --json without git → exit 1, stdout empty, error on stderr', async () => {
    const r0 = await track(makeRepo({ 'a.ts': 'export {};\n' }, { git: false }));
    const r = await cli(['detect', '--json'], r0.dir);
    expect(r.exitCode).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('git init');
  });
});

describe('maestrokit skills add (CLI)', () => {
  it('AC7: no install → exit 1 with a hint to run maestrokit init', async () => {
    const repo = await track(makeMixedRepo());
    const r = await cli(['skills', 'add', 'rn-core'], repo.dir);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('maestrokit init');
    expect(await exists(path.join(repo.dir, '.claude'))).toBe(false);
  });

  it('AC7: an unknown name → exit 1 listing the known stack skills; nothing is added (all-or-nothing)', async () => {
    const repo = await track(makeMixedRepo());
    await init(repo.dir);
    const before = await skillDirs(repo.dir);
    const r = await cli(['skills', 'add', 'rn-core', 'nope'], repo.dir);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('nope');
    for (const name of ['rn-core', 'flutter-core', 'dart-core']) expect(r.stderr).toContain(name);
    expect(await skillDirs(repo.dir)).toEqual(before);
  });

  it('AC7: an already installed skill → "already installed", exit 0', async () => {
    const repo = await track(makeMixedRepo());
    await init(repo.dir);
    expect((await cli(['skills', 'add', 'rn-core'], repo.dir)).exitCode).toBe(0);
    const r = await cli(['skills', 'add', 'rn-core'], repo.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(both(r)).toContain('already installed');
  });

  it('AC7: an install from another maestrokit version → exit 1 with a hint to run maestrokit update; nothing added', async () => {
    const repo = await track(makeMixedRepo());
    await init(repo.dir);
    const recFile = path.join(repo.dir, '.maestrokit', 'install.json');
    const rec = JSON.parse(await readFile(recFile, 'utf8')) as { packageVersion: string };
    await writeFile(recFile, `${JSON.stringify({ ...rec, packageVersion: '0.0.1' }, null, 2)}\n`);
    const r = await cli(['skills', 'add', 'rn-core'], repo.dir);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('maestrokit update');
    expect(await exists(path.join(repo.dir, '.claude', 'skills', 'rn-core'))).toBe(false);
  });

  it.each([
    ['neither names nor --suggested', ['skills', 'add']],
    ['names and --suggested together', ['skills', 'add', 'rn-core', '--suggested']],
  ])('AC7: %s → usage error, exit 2', async (_label, args) => {
    const repo = await track(makeMixedRepo());
    await init(repo.dir);
    const r = await cli(args, repo.dir);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).not.toContain('unknown command');
    expect(await exists(path.join(repo.dir, '.claude', 'skills', 'rn-core'))).toBe(false);
  });

  it('AC8: --suggested adds every suggestion; a second detect suggests none of them', async () => {
    const repo = await track(makeMixedRepo());
    await init(repo.dir);
    const r = await cli(['skills', 'add', '--suggested'], repo.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    const dirs = await skillDirs(repo.dir);
    for (const name of RN_SUGGESTIONS) expect(dirs).toContain(name);
    expect(await suggested(repo.dir)).toEqual([]);
  });

  it('AC8: --suggested with nothing to suggest → a message, exit 0, nothing added', async () => {
    const repo = await track(makeRepo(GO_ONLY_FILES));
    await init(repo.dir);
    const before = await skillDirs(repo.dir);
    const r = await cli(['skills', 'add', '--suggested'], repo.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(both(r).trim()).not.toBe('');
    expect(await skillDirs(repo.dir)).toEqual(before);
  });
});
