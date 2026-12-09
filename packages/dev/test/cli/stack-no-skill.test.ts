import { realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FLUTTER_APP_FILES, makeRepo, MOBILE_PACKAGE_JSON, type DetectRepo } from '../helpers/detect-repo.js';
import { changesetPath, fileAt } from '../helpers/repo-root.js';
import { runCli, type CliResult } from '../helpers/run-cli.js';
import { exists, makeTempDir, removeDir, writeText } from '../helpers/temp.js';

// A language with no shipped stack skill is named in one line: detect, detect --json, skills add --suggested, init learn step (AC1–AC7).

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function repo(files: Readonly<Record<string, string>>): Promise<DetectRepo> {
  const r = await makeRepo(files);
  cleanup.push(r.root);
  return r;
}
const cli = (args: readonly string[], cwd: string, env: Record<string, string> = {}): Promise<CliResult> =>
  runCli(args, { cwd, env: { GIT_CEILING_DIRECTORIES: realpathSync(os.tmpdir()), ...env } });
async function homeEnv(): Promise<Record<string, string>> {
  const home = await makeTempDir('mk-home-');
  cleanup.push(home);
  return { HOME: home, USERPROFILE: home };
}

const many = (prefix: string, ext: string, n: number, text = 'x = 1\n'): Record<string, string> =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}/f${String(i)}.${ext}`, text]));
const PY8_TS2: Record<string, string> = { ...many('app', 'py', 8), ...many('web', 'ts', 2, 'export {};\n'), 'pyproject.toml': '[project]\nname = "x"\n' };
const PY_GO: Record<string, string> = { ...many('app', 'py', 5), ...many('svc', 'go', 5, 'package svc\n') };
const PY_ONLY: Record<string, string> = { ...many('app', 'py', 8), 'pyproject.toml': '[project]\nname = "x"\n' };
const RN_TS: Record<string, string> = { 'package.json': MOBILE_PACKAGE_JSON, ...many('src', 'ts', 6, 'export {};\n') };
const RN_JS: Record<string, string> = { 'package.json': MOBILE_PACKAGE_JSON, ...many('src', 'js', 6, 'export {};\n') };

/** The lines of `text` that mention a "no skill" notice for a language. */
const noticeLines = (text: string): string[] => text.split('\n').filter((l) => /no maestrokit skill/i.test(l));
interface UncoveredJson { uncovered: { language: string; share: number }[]; languages: unknown; manifests: unknown; suggestions: unknown }
async function uncovered(dir: string): Promise<UncoveredJson> {
  const r = await cli(['detect', '--json'], dir);
  expect(r.exitCode, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as UncoveredJson;
}

describe('AC1: detect prints the notice', () => {
  it('AC1: one line names Python and its share, says the flows still work, points to own -core / -testing skills and the README section', async () => {
    const r0 = await repo(PY8_TS2);
    const r = await cli(['detect'], r0.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    const lines = noticeLines(r.stdout);
    expect(lines, r.stdout).toHaveLength(1);
    expect(lines[0]).toMatch(/Python/);
    expect(lines[0]).toMatch(/80\s?%/);
    expect(lines[0]).toMatch(/flows still work/);
    expect(lines[0]).toContain('python-core');
    expect(lines[0]).toContain('python-testing');
    expect(lines[0]).toContain('Your own skills and other stacks');
  });

  it('AC1: several uncovered languages → still one line, listing all of them', async () => {
    const r0 = await repo(PY_GO);
    const r = await cli(['detect'], r0.dir);
    const lines = noticeLines(r.stdout);
    expect(lines, r.stdout).toHaveLength(1);
    expect(lines[0]).toMatch(/Python/);
    expect(lines[0]).toMatch(/Go/);
  });

  it('AC1: a covered project prints no such line', async () => {
    const r0 = await repo(RN_TS);
    const r = await cli(['detect'], r0.dir);
    expect(noticeLines(r.stdout)).toEqual([]);
  });
});

describe('AC2: detect --json', () => {
  it('AC2: uncovered lists Python with its share as a number; existing keys stay', async () => {
    const r0 = await repo(PY8_TS2);
    const json = await uncovered(r0.dir);
    expect(json.uncovered).toEqual([{ language: 'Python', share: 80 }]);
    for (const key of ['languages', 'manifests', 'suggestions']) expect(json, key).toHaveProperty(key);
  });

  it('AC2: two uncovered languages → two entries', async () => {
    const r0 = await repo(PY_GO);
    const json = await uncovered(r0.dir);
    expect(json.uncovered.map((u) => u.language).sort()).toEqual(['Go', 'Python']);
    for (const u of json.uncovered) expect(typeof u.share).toBe('number');
  });

  it('AC2: a covered project has uncovered: []', async () => {
    const r0 = await repo(RN_TS);
    expect((await uncovered(r0.dir)).uncovered).toEqual([]);
  });
});

describe('AC3: skills add --suggested', () => {
  it('AC3: prints the same line, exit 0, nothing added', async () => {
    const r0 = await repo(PY_ONLY);
    const env = await homeEnv();
    const init = await cli(['init', '--agent', 'claude'], r0.dir, env);
    expect(init.exitCode, init.stderr).toBe(0);
    const before = (await readdir(path.join(r0.dir, '.claude'), { recursive: true })).sort();
    const detect = noticeLines((await cli(['detect'], r0.dir, env)).stdout);
    const r = await cli(['skills', 'add', '--suggested'], r0.dir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const lines = noticeLines(r.stdout);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe(detect[0]);
    expect(lines[0]).toMatch(/Python/);
    expect((await readdir(path.join(r0.dir, '.claude'), { recursive: true })).sort()).toEqual(before);
  });

  it('AC3: a covered project prints no such line', async () => {
    const r0 = await repo(RN_TS);
    const env = await homeEnv();
    expect((await cli(['init', '--agent', 'claude'], r0.dir, env)).exitCode).toBe(0);
    const r = await cli(['skills', 'add', '--suggested'], r0.dir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(noticeLines(r.stdout)).toEqual([]);
  });
});

describe('AC4: init learn step', () => {
  it.each(['shallow', 'deep'])('AC4: --learn %s prints the line after the stack-skills line', async (mode) => {
    const r0 = await repo(PY8_TS2);
    const r = await cli(['init', '--agent', 'claude', '--learn', mode], r0.dir, await homeEnv());
    expect(r.exitCode, r.stderr).toBe(0);
    const lines = noticeLines(r.stdout);
    expect(lines, r.stdout).toHaveLength(1);
    expect(lines[0]).toMatch(/Python/);
    expect(r.stdout.indexOf('stack skills added')).toBeGreaterThanOrEqual(0);
    expect(r.stdout.indexOf(lines[0] ?? '')).toBeGreaterThan(r.stdout.indexOf('stack skills added'));
  });

  it('AC4: --learn skip prints no such line', async () => {
    const r0 = await repo(PY8_TS2);
    const r = await cli(['init', '--agent', 'claude', '--learn', 'skip'], r0.dir, await homeEnv());
    expect(r.exitCode, r.stderr).toBe(0);
    expect(noticeLines(r.stdout)).toEqual([]);
  });

  it('AC4: no stack skills and a covered project → no line, exit 0', async () => {
    const r0 = await repo(RN_TS);
    const r = await cli(['init', '--agent', 'claude', '--learn', 'shallow'], r0.dir, await homeEnv());
    expect(r.exitCode, r.stderr).toBe(0);
    expect(noticeLines(r.stdout)).toEqual([]);
  });
});

describe('AC5: covered projects stay silent', () => {
  it.each([
    ['Expo / RN app in TypeScript', RN_TS],
    ['RN app in JavaScript', RN_JS],
    ['Flutter app', FLUTTER_APP_FILES],
    ['TypeScript-only project', { 'package.json': '{"name":"x"}\n', ...many('src', 'ts', 5, 'export {};\n') }],
    ['RN app with a few .kt files in android/ (under 10 %)', { ...RN_TS, ...many('android/app/src/main/kotlin', 'kt', 1, 'class A\n'), ...many('src/more', 'ts', 9, 'export {};\n') }],
  ] as const)('AC5: %s → no line, uncovered []', async (_name, files) => {
    const r0 = await repo(files);
    const d = await cli(['detect'], r0.dir);
    expect(d.exitCode, d.stderr).toBe(0);
    expect(noticeLines(d.stdout)).toEqual([]);
    expect((await uncovered(r0.dir)).uncovered).toEqual([]);
  });
});

describe('AC6: what counts as covered', () => {
  it('AC6(a): Dart files with no pubspec.yaml are covered by the dart-core files rule', async () => {
    const r0 = await repo(many('lib', 'dart', 4, 'void main() {}\n'));
    expect((await uncovered(r0.dir)).uncovered).toEqual([]);
  });

  it('AC6(b): JavaScript in a package.json project that matched rn-core is covered; without a manifest it is not', async () => {
    const withManifest = await repo(RN_JS);
    expect((await uncovered(withManifest.dir)).uncovered).toEqual([]);
    const bare = await repo(many('src', 'js', 5, 'export {};\n'));
    expect((await uncovered(bare.dir)).uncovered).toEqual([{ language: 'JavaScript', share: 100 }]);
  });

  it('AC6(c): an installed python-core in .claude/skills/ covers Python', async () => {
    const r0 = await repo(PY8_TS2);
    await writeText(path.join(r0.dir, '.claude', 'skills', 'python-core', 'SKILL.md'), '---\nname: python-core\ndescription: own\n---\n');
    const d = await cli(['detect'], r0.dir);
    expect(noticeLines(d.stdout)).toEqual([]);
    expect((await uncovered(r0.dir)).uncovered).toEqual([]);
  });

  it('AC6(c): the name is the lower-case language (kotlin-core covers Kotlin; python-testing alone covers nothing)', async () => {
    const kt = await repo({ ...many('app', 'kt', 5, 'class A\n') });
    await writeText(path.join(kt.dir, '.claude', 'skills', 'kotlin-core', 'SKILL.md'), '---\nname: kotlin-core\ndescription: own\n---\n');
    expect((await uncovered(kt.dir)).uncovered).toEqual([]);
    const py = await repo(PY8_TS2);
    await writeText(path.join(py.dir, '.claude', 'skills', 'python-testing', 'SKILL.md'), '---\nname: python-testing\ndescription: own\n---\n');
    expect((await uncovered(py.dir)).uncovered).toEqual([{ language: 'Python', share: 80 }]);
  });

  it('AC6: exactly at the 10 % floor counts (Python 1 of 10 files), under it does not', async () => {
    const at = await repo({ ...many('app', 'py', 1), ...many('src', 'ts', 9, 'export {};\n') });
    expect((await uncovered(at.dir)).uncovered).toEqual([{ language: 'Python', share: 10 }]);
    const under = await repo({ ...many('app', 'py', 1), ...many('src', 'ts', 10, 'export {};\n') });
    expect((await uncovered(under.dir)).uncovered).toEqual([]);
  });
});

describe('AC7: docs and release files', () => {
  it('AC7: README "Your own skills and other stacks" says detect and the learn step name a language with no shipped skill', async () => {
    const text = await readFile(fileAt('README.md'), 'utf8');
    const start = text.indexOf('Your own skills and other stacks');
    expect(start).toBeGreaterThanOrEqual(0);
    const section = text.slice(start, text.indexOf('</details>', start));
    expect(section).toMatch(/detect/);
    expect(section).toMatch(/learn/i);
    expect(section).toMatch(/no (shipped )?skill/i);
  });

  it('AC7: a patch changeset for maestrokit exists', async () => {
    const file = changesetPath('stack-no-skill.md');
    expect(await exists(file)).toBe(true);
    expect(await readFile(file, 'utf8')).toMatch(/['"]?maestrokit['"]?:\s*patch/);
  });
});
