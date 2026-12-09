import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FLUTTER_APP_FILES, makeRepo, MOBILE_PACKAGE_JSON, type DetectRepo } from '../helpers/detect-repo.js';
import { runCli, type CliResult } from '../helpers/run-cli.js';
import { exists, makeTempDir, removeDir } from '../helpers/temp.js';

// Next.js core skill: detect offers it, no notice, `skills add` installs it (AC3, AC4 dev).
const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
const cli = (args: readonly string[], cwd: string, env: Record<string, string> = {}): Promise<CliResult> =>
  runCli(args, { cwd, env: { GIT_CEILING_DIRECTORIES: realpathSync(os.tmpdir()), ...env } });
async function repo(files: Readonly<Record<string, string>>): Promise<DetectRepo> {
  const r = await makeRepo(files);
  cleanup.push(r.root);
  return r;
}
const pkg = (deps: Record<string, string>): string => `${JSON.stringify({ name: 'web', private: true, dependencies: deps }, null, 2)}\n`;
const NEXT_FILES: Record<string, string> = {
  'package.json': pkg({ next: '16.5.1', react: '19.0.0', 'react-dom': '19.0.0' }),
  'app/page.tsx': 'export default function Page() { return null; }\n',
  'app/layout.tsx': 'export default function Layout() { return null; }\n',
  'lib/db.ts': 'export const db = 1;\n',
};
interface DetectJson { suggestions: { skill: string; reason: string }[]; uncovered?: { language: string }[] }
async function detect(dir: string): Promise<DetectJson> {
  const r = await cli(['detect', '--json'], dir);
  expect(r.exitCode, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as DetectJson;
}
const names = (j: DetectJson): string[] => j.suggestions.map((s) => s.skill);

describe('AC3: detect for a Next.js project', () => {
  it('AC3: a package.json depending on next is offered nextjs-core', async () => {
    const r0 = await repo(NEXT_FILES);
    const j = await detect(r0.dir);
    expect(names(j)).toContain('nextjs-core');
    expect(j.suggestions.find((s) => s.skill === 'nextjs-core')?.reason).toMatch(/next/);
  });

  it('AC3: ts-core is offered with it, and nothing from React Native or Flutter', async () => {
    const r0 = await repo(NEXT_FILES);
    const n = names(await detect(r0.dir));
    expect(n).toContain('ts-core');
    for (const other of ['rn-core', 'rn-testing', 'expo-core', 'flutter-core']) expect(n, other).not.toContain(other);
  });

  it('AC3: a React Native / Expo project is not offered nextjs-core', async () => {
    const r0 = await repo({ 'package.json': MOBILE_PACKAGE_JSON, 'src/a.ts': 'export {};\n' });
    expect(names(await detect(r0.dir))).not.toContain('nextjs-core');
  });

  it('AC3: a Flutter project is not offered nextjs-core', async () => {
    const r0 = await repo(FLUTTER_APP_FILES);
    expect(names(await detect(r0.dir))).not.toContain('nextjs-core');
  });

  it('AC3: a plain TypeScript package without next is not offered nextjs-core', async () => {
    const r0 = await repo({ 'package.json': pkg({ react: '19.0.0' }), 'src/a.ts': 'export {};\n' });
    expect(names(await detect(r0.dir))).not.toContain('nextjs-core');
  });

  it('AC3: a Next.js project gets no "no maestrokit skill" notice, in text or JSON', async () => {
    const r0 = await repo(NEXT_FILES);
    const text = await cli(['detect'], r0.dir);
    expect(text.exitCode, text.stderr).toBe(0);
    expect(text.stdout).not.toMatch(/no maestrokit skill/i);
    expect(text.stdout).toContain('nextjs-core');
    expect((await detect(r0.dir)).uncovered ?? []).toEqual([]);
  });
});

describe('AC4: skills add nextjs-core (dev)', () => {
  it('AC4: installs the skill into .claude/skills/nextjs-core with its SKILL.md', async () => {
    const r0 = await repo(NEXT_FILES);
    const home = await makeTempDir('mk-home-');
    cleanup.push(home);
    const env = { HOME: home, USERPROFILE: home };
    const init = await cli(['init', '--agent', 'claude'], r0.dir, env);
    expect(init.exitCode, init.stderr).toBe(0);
    const r = await cli(['skills', 'add', 'nextjs-core'], r0.dir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    const file = path.join(r0.dir, '.claude', 'skills', 'nextjs-core', 'SKILL.md');
    expect(await exists(file)).toBe(true);
    expect(await readFile(file, 'utf8')).toMatch(/^name: nextjs-core$/m);
  });

  it('AC4: an unknown-name error lists nextjs-core among the known stack skills', async () => {
    const r0 = await repo(NEXT_FILES);
    expect((await cli(['init', '--agent', 'claude'], r0.dir)).exitCode).toBe(0);
    const r = await cli(['skills', 'add', 'nope'], r0.dir);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('nextjs-core');
  });
});
