import { existsSync, readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { DEV_ROOT, HAS_VIBE, packList, runDev, runVibe, VIBE_ROOT } from './helpers.js';

// Empty folder to a first app: git init by init, the new-app step, a commit per part, "go back".
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function bareFolder(): Promise<{ dir: string; env: Record<string, string> }> {
  const dir = await makeTempDir('mk-nogit-');
  const home = await makeTempDir('mk-home-');
  cleanup.push(dir, home);
  return { dir, env: { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: path.dirname(dir) } };
}

const at = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
const text = (rel: string): string => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8').replace(/\r\n/g, '\n') : '');
const lineCount = (t: string): number => t.replace(/\n$/, '').split('\n').length;
const STEP = 'shared/mk-new-app/SKILL.md';
const ASSIST = 'shared/mk-assist/SKILL.md';

describe.skipIf(!HAS_VIBE)('AC1: init in a folder without git', () => {
  it('AC1: vibe init runs git init (says so in one line), installs, makes no commit', async () => {
    const { dir, env } = await bareFolder();
    const r = await runVibe(['init', '--learn', 'skip'], dir, env);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect((r.stdout + r.stderr).split('\n').filter((l) => /git init/i.test(l))).toHaveLength(1);
    expect(existsSync(path.join(dir, '.git'))).toBe(true);
    expect(existsSync(path.join(dir, '.claude'))).toBe(true);
    expect(existsSync(path.join(dir, '.maestrokit', 'install.json'))).toBe(true);
    const log = await execa('git', ['rev-list', '--all', '--count'], { cwd: dir, reject: false });
    expect(log.stdout.trim()).toBe('0');
  });

  it('AC1: git missing → exit 1, a plain hint to install Git, nothing written', async () => {
    const { dir, env } = await bareFolder();
    const noGit = await makeTempDir('mk-nopath-');
    cleanup.push(noGit);
    const r = await runVibe(['init', '--learn', 'skip'], dir, { ...env, PATH: noGit });
    expect(r.exitCode).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/install git/i);
    expect(await readdir(dir)).toEqual([]);
  });

  it('AC1: maestrokit (dev) still refuses a folder without git and creates nothing', async () => {
    const { dir, env } = await bareFolder();
    const r = await runDev(['init', '--learn', 'skip'], dir, env);
    expect(r.exitCode).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/needs a git repository/);
    expect(await readdir(dir)).toEqual([]);
  });
});

describe.skipIf(!HAS_VIBE)('AC2: the new-app step', () => {
  it('AC2: the step ships with version: and at most 60 lines', () => {
    const t = text(STEP);
    expect(t).not.toBe('');
    expect(t).toMatch(/^version:\s*\d+\.\d+\.\d+/m);
    expect(lineCount(t)).toBeLessThanOrEqual(60);
  });

  it('AC2: empty folder test (package.json, pubspec.yaml) → first part is "create the app"', () => {
    const t = text(STEP);
    expect(t).toContain('package.json');
    expect(t).toContain('pubspec.yaml');
    expect(t).toMatch(/create the app/i);
  });

  it('AC2: Expo with the TypeScript template by default, Flutter only on request, command from the official docs', () => {
    const t = text(STEP);
    expect(t).toMatch(/Expo/);
    expect(t).toMatch(/TypeScript/);
    expect(t).toMatch(/Flutter/);
    expect(t).toMatch(/official docs?/i);
    expect(t).toMatch(/current folder/i);
    expect(t).toContain('.maestrokit/');
    expect(t).toContain('.claude/');
  });

  it('AC2: then skills add --suggested, the learn step, and commands in config.yml', () => {
    const t = text(STEP);
    expect(t).toContain('npx maestrokit-vibe skills add --suggested');
    expect(t).toMatch(/learn/i);
    expect(t).toContain('.maestrokit/config.yml');
    for (const c of ['typecheck', 'lint', 'test']) expect(t, c).toContain(c);
  });

  it('AC2: the report says how to open the app (Expo Go QR / flutter run)', () => {
    const t = text(STEP);
    expect(t).toMatch(/Expo Go/);
    expect(t).toContain('flutter run');
  });

  it('AC2: init installs the step to .maestrokit/steps/mk-new-app/SKILL.md', async () => {
    const { dir, env } = await bareFolder();
    await runVibe(['init', '--learn', 'skip'], dir, env);
    expect(existsSync(path.join(dir, '.maestrokit', 'steps', 'mk-new-app', 'SKILL.md'))).toBe(true);
  });
});

describe.skipIf(!HAS_VIBE)('AC3: assist names the new-app step and commits each part', () => {
  it('AC3: mk-assist names mk-new-app for an empty folder', () => {
    const t = text(ASSIST);
    expect(t).toContain('mk-new-app');
    expect(t).toMatch(/empty folder/i);
  });

  it('AC3: after close-check exits 0: skills add --suggested, then a commit of the part, in both the full run and the fast path', () => {
    const t = text(ASSIST);
    expect(t).toContain('npx maestrokit-vibe skills add --suggested');
    expect(t).toContain('git add -A');
    expect(t).toMatch(/close-check[\s\S]*skills add --suggested[\s\S]*git add -A/);
    const fast = /## Fast path[\s\S]*?(?=\n## )/.exec(t)?.[0] ?? '';
    expect(fast).toMatch(/commit/i);
  });

  it('AC3: one plain-line message, no AI trailers, the user\'s own identity, two git config lines when missing', () => {
    const t = text(ASSIST);
    expect(t).toMatch(/one-line message/i);
    expect(t).toMatch(/no AI trailers/i);
    expect(t).toContain('git config user.name');
    expect(t).toContain('git config user.email');
  });

  it('AC3: the report gives the restore point (short sha)', () => {
    expect(text(ASSIST)).toMatch(/restore point[^\n]*sha|short sha[^\n]*restore point/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC4: save commit before a part', () => {
  it('AC4: uncommitted changes outside .maestrokit/ → one commit "Save work before <part>" at Base', () => {
    const t = text(ASSIST);
    expect(t).toContain('Save work before');
    expect(t).toMatch(/outside `?\.maestrokit\/`?/);
    expect(t).toMatch(/Base:/);
  });
});

describe.skipIf(!HAS_VIBE)('AC5: go back', () => {
  it('AC5: lists the last parts from git log (sha, message, date), default the last', () => {
    const t = text(ASSIST);
    expect(t).toMatch(/go back/i);
    expect(t).toContain('git log');
    expect(t).toMatch(/sha/);
    expect(t).toMatch(/date/);
    expect(t).toMatch(/default[^\n]*last/i);
  });

  it('AC5: runs git revert --no-edit <sha>, never reset --hard or force', () => {
    const t = text(ASSIST);
    expect(t).toContain('git revert --no-edit');
    expect(t).toMatch(/never[^\n]*reset --hard/i);
    expect(t).toMatch(/never[^\n]*force/i);
  });

  it('AC5: a conflict → git revert --abort and plain words; the revert is noted in .maestrokit/notes/ and the plan row', () => {
    const t = text(ASSIST);
    expect(t).toContain('git revert --abort');
    expect(t).toContain('.maestrokit/notes/');
    expect(t).toMatch(/plan row/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC6: R6 allows exactly five git writes', () => {
  const r6 = (): string => /- \*\*R6[^\n]*/.exec(text('rules/mk-rules.md'))?.[0] ?? '';

  it('AC6: R6 names git init (by init), the first commit, the part commit, the save commit and git revert', () => {
    const t = r6();
    expect(t).toContain('git init');
    expect(t).toContain('git revert');
    expect(t).toMatch(/part commit/i);
    expect(t).toMatch(/save commit/i);
    expect(t).toMatch(/exactly/i);
  });

  it('AC6: R6 still forbids merge, force push, reset --hard, stash, checkout --, restore, clean', () => {
    const t = r6();
    for (const f of ['merge', 'force push', 'reset --hard', 'git stash', 'git checkout --', 'git restore', 'git clean']) expect(t, f).toContain(f);
  });
});

describe.skipIf(!HAS_VIBE)('AC7: packages', () => {
  it('AC7: the vibe pack list holds the new step and the dev (maestrokit) pack list does not', async () => {
    expect(await packList(VIBE_ROOT)).toContain('shared/mk-new-app/SKILL.md');
    expect((await packList(DEV_ROOT)).filter((f) => f.includes('mk-new-app'))).toEqual([]);
  });
});
