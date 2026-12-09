import { realpathSync } from 'node:fs';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initAgents } from '../helpers/codex.js';
import { gitExcludePath } from '../helpers/git.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { exists, listTree, makeTempDir, removeDir, REPO_ROOT } from '../helpers/temp.js';
import { projectState, readRecord, uninstallIn, updateIn } from '../helpers/update.js';

// -fast commands: init installs /mk-feat-fast and /mk-fix-fast for every agent, no -notest file;
// update from an install made with the -notest commands removes them (or keeps an edited one) and installs the new ones.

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
async function project(): Promise<ProjectSetup> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  return s;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const FLOWS = ['mk-feat-fast', 'mk-fix-fast'] as const;
const OLD_FLOWS = ['mk-feat-notest', 'mk-fix-notest'] as const;
const CLAUDE_OLD = OLD_FLOWS.map((f) => `.claude/commands/${f}.md`);
const CLAUDE_NEW = FLOWS.map((f) => `.claude/commands/${f}.md`);

/** The package content as an "older" package that still ships the -notest commands. */
async function oldContent(): Promise<string> {
  const root = await makeTempDir('mk-content-');
  cleanup.push(root);
  for (const top of ['commands', 'agents', 'rules', 'shared', 'tech']) await cp(path.join(REPO_ROOT, top), path.join(root, top), { recursive: true });
  for (const f of FLOWS) await rm(path.join(root, 'commands', `${f}.md`), { force: true });
  for (const f of OLD_FLOWS) await cp(path.join(REPO_ROOT, 'commands', 'mk-feat.md'), path.join(root, 'commands', `${f}.md`));
  return root;
}

describe('init installs the -fast commands for every agent (AC3)', () => {
  it('AC3: claude → .claude/commands/mk-feat-fast.md and mk-fix-fast.md, recorded; no -notest file', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    for (const rel of CLAUDE_NEW) expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    for (const rel of CLAUDE_OLD) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
    const paths = (await readRecord(s.projectDir)).files.map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(CLAUDE_NEW));
    expect(paths.filter((p) => p.includes('notest'))).toEqual([]);
  });

  it.each([
    ['codex', '.agents/skills'],
    ['antigravity', '.agents/skills'],
    ['cursor', '.cursor/skills'],
  ] as const)('AC3: %s → %s/mk-feat-fast and mk-fix-fast skills; no -notest skill', async (agent, dir) => {
    const s = await project();
    await initAgents(s.projectDir, [agent]);
    for (const f of FLOWS) expect(await exists(abs(s.projectDir, `${dir}/${f}/SKILL.md`)), f).toBe(true);
    for (const f of OLD_FLOWS) expect(await exists(abs(s.projectDir, `${dir}/${f}`)), f).toBe(false);
    const paths = (await readRecord(s.projectDir)).files.map((f) => f.path);
    expect(paths.filter((p) => p.includes('notest'))).toEqual([]);
  });

  it('AC3: no installed file anywhere is named or mentions -notest (claude, codex, cursor)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude', 'codex', 'cursor']);
    const files = (await listTree(s.projectDir, { skip: (r) => r.split('/').includes('.git') })).filter((r) => !r.endsWith('/'));
    for (const rel of files) {
      expect(rel.includes('notest'), rel).toBe(false);
      expect((await readFile(abs(s.projectDir, rel), 'utf8')).includes('-notest'), rel).toBe(false);
    }
  });
});

describe('update from an install made with the -notest commands (AC4)', () => {
  async function oldInstall(): Promise<ProjectSetup> {
    const s = await project();
    await initAgents(s.projectDir, ['claude'], { contentRoot: await oldContent(), version: '0.1.0-beta.2' });
    for (const rel of CLAUDE_OLD) expect(await exists(abs(s.projectDir, rel)), `${rel} installed by the old package`).toBe(true);
    return s;
  }

  it('AC4: unchanged old command files are removed and the -fast ones installed and recorded', async () => {
    const s = await oldInstall();
    await updateIn(s.projectDir, { version: '0.1.0-beta.3' });
    for (const rel of CLAUDE_OLD) expect(await exists(abs(s.projectDir, rel)), rel).toBe(false);
    for (const rel of CLAUDE_NEW) expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    const paths = (await readRecord(s.projectDir)).files.map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(CLAUDE_NEW));
    expect(paths.filter((p) => p.includes('notest'))).toEqual([]);
  });

  it('AC4: an edited old command file is kept and reported as no longer shipped; the other one is removed', async () => {
    const s = await oldInstall();
    const mine = CLAUDE_OLD[0]!;
    await writeFile(abs(s.projectDir, mine), 'my own flow\n');
    const { result, out } = await updateIn(s.projectDir, { version: '0.1.0-beta.3' });
    expect(await readFile(abs(s.projectDir, mine), 'utf8')).toBe('my own flow\n');
    expect(result.kept).toEqual([mine]);
    expect(out.stdout()).toContain('no longer shipped');
    expect(await exists(abs(s.projectDir, CLAUDE_OLD[1]!))).toBe(false);
    for (const rel of CLAUDE_NEW) expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
  });

  it('AC4: an unchanged old Codex flow skill is removed and the new one installed', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['codex'], { contentRoot: await oldContent(), version: '0.1.0-beta.2' });
    for (const f of OLD_FLOWS) expect(await exists(abs(s.projectDir, `.agents/skills/${f}/SKILL.md`)), f).toBe(true);
    await updateIn(s.projectDir, { version: '0.1.0-beta.3' });
    for (const f of OLD_FLOWS) expect(await exists(abs(s.projectDir, `.agents/skills/${f}`)), f).toBe(false);
    for (const f of FLOWS) expect(await exists(abs(s.projectDir, `.agents/skills/${f}/SKILL.md`)), f).toBe(true);
  });

  it('AC4: uninstall after the update leaves the tree as before init', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    await initAgents(s.projectDir, ['claude'], { contentRoot: await oldContent(), version: '0.1.0-beta.2' });
    await updateIn(s.projectDir, { version: '0.1.0-beta.3' });
    await uninstallIn(s.projectDir, { yes: true });
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});
