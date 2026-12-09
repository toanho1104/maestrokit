import { realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeRepo, type DetectRepo } from '../helpers/detect-repo.js';
import { runCli, type CliResult } from '../helpers/run-cli.js';
import { makeTempDir, removeDir, writeText } from '../helpers/temp.js';

// A language with no shipped stack skill: the notice is the first line plus three option lines (detect, skills add, init learn step),
// and a hand-made `<lang>-core` skill stays untouched and silences the notice.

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
const PY_ONLY: Record<string, string> = { ...many('app', 'py', 8), 'pyproject.toml': '[project]\nname = "x"\n' };

/** The notice line and the three lines after it (undefined when there is no notice). */
function block(text: string): string[] | undefined {
  const all = text.split('\n').map((l) => l.trim());
  const i = all.findIndex((l) => /no maestrokit skill/i.test(l));
  return i === -1 ? undefined : all.slice(i, i + 4);
}
const OUTSIDE = '3. add an outside skill to your agent\'s skills folder (README: "Your own skills and other stacks")';

function expectOptions(lines: string[] | undefined, who: RegExp): void {
  expect(lines, 'notice block').toBeDefined();
  expect(lines).toHaveLength(4);
  expect(lines?.[0]).toMatch(/Python/);
  expect(lines?.[1]).toBe('1. skip (not recommended)');
  expect(lines?.[2]).toMatch(/^2\. recommended: /);
  expect(lines?.[2]).toMatch(who);
  expect(lines?.[2]).toMatch(/writes python-core and python-testing from the official docs and your code$/);
  expect(lines?.[3]).toBe(OUTSIDE);
}

describe('AC1: the notice has three options', () => {
  it('AC1: detect prints the notice line, then the three option lines (dev: /mk-learn-shallow writes)', async () => {
    const r0 = await repo(PY_ONLY);
    const r = await cli(['detect'], r0.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    expectOptions(block(r.stdout), /\/mk-learn-shallow writes/);
  });

  it('AC1: detect --json keeps its keys and the uncovered list, without option text', async () => {
    const r0 = await repo(PY_ONLY);
    const r = await cli(['detect', '--json'], r0.dir);
    const json = JSON.parse(r.stdout) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(['languages', 'manifests', 'suggestions', 'uncovered']);
    expect(json.uncovered).toEqual([{ language: 'Python', share: 100 }]);
    expect(r.stdout).not.toMatch(/recommended/);
  });

  it('AC1: skills add --suggested prints the same notice block as detect', async () => {
    const r0 = await repo(PY_ONLY);
    const env = await homeEnv();
    expect((await cli(['init', '--agent', 'claude'], r0.dir, env)).exitCode).toBe(0);
    const detect = block((await cli(['detect'], r0.dir, env)).stdout);
    const r = await cli(['skills', 'add', '--suggested'], r0.dir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expectOptions(block(r.stdout), /\/mk-learn-shallow writes/);
    expect(block(r.stdout)).toEqual(detect);
  });

  it('AC1: the init learn step prints the notice and the options after the stack-skills line', async () => {
    const r0 = await repo(PY_ONLY);
    const r = await cli(['init', '--agent', 'claude', '--learn', 'shallow'], r0.dir, await homeEnv());
    expect(r.exitCode, r.stderr).toBe(0);
    expectOptions(block(r.stdout), /\/mk-learn-shallow writes/);
    expect(r.stdout.indexOf('1. skip (not recommended)')).toBeGreaterThan(r.stdout.indexOf('stack skills'));
  });

  it('AC1: a Codex-only install names the `$` form of the learn command', async () => {
    const r0 = await repo(PY_ONLY);
    const r = await cli(['init', '--agent', 'codex', '--learn', 'shallow'], r0.dir, await homeEnv());
    expect(r.exitCode, r.stderr).toBe(0);
    expectOptions(block(r.stdout), /\$mk-learn-shallow writes/);
  });
});

describe('AC5: a project-made skill is left alone and silences the notice', () => {
  const MADE = '---\nname: python-core\ndescription: Python rules of this project\nversion: 0.1.0\n---\n<!-- project-made by maestrokit — sources: https://docs.python.org/3/ -->\n# python-core\n';

  async function installed(): Promise<{ dir: string; env: Record<string, string>; file: string }> {
    const r0 = await repo(PY_ONLY);
    const env = await homeEnv();
    expect((await cli(['init', '--agent', 'claude'], r0.dir, env)).exitCode).toBe(0);
    const file = path.join(r0.dir, '.claude', 'skills', 'python-core', 'SKILL.md');
    await writeText(file, MADE);
    return { dir: r0.dir, env, file };
  }

  it('AC5: detect shows no uncovered Python and no option lines', async () => {
    const { dir, env } = await installed();
    const r = await cli(['detect'], dir, env);
    expect(r.stdout).not.toMatch(/skip \(not recommended\)/);
    const json = JSON.parse((await cli(['detect', '--json'], dir, env)).stdout) as { uncovered: unknown[] };
    expect(json.uncovered).toEqual([]);
  });

  it('AC5: update keeps the file byte for byte', async () => {
    const { dir, env, file } = await installed();
    const r = await cli(['update'], dir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await readFile(file, 'utf8')).toBe(MADE);
  });

  it('AC5: uninstall keeps the project-made folder', async () => {
    const { dir, env, file } = await installed();
    const r = await cli(['uninstall', '--yes'], dir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await readFile(file, 'utf8')).toBe(MADE);
    expect(await readdir(path.dirname(file))).toEqual(['SKILL.md']);
  });
});
