import { realpathSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { runSkillsAdd } from '@maestrokit/core/commands/skills.js';
import { initAgents, type Agent } from '../helpers/codex.js';
import { sourceSkill } from '../helpers/content.js';
import { gitExcludePath } from '../helpers/git.js';
import { createTestIo } from '../helpers/io.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { installedSkillMdMismatches } from '../helpers/skill-md.js';
import { exists, readJson, removeDir, REPO_ROOT, toPosix } from '../helpers/temp.js';
import { excludeBlock, pkgWith, uninstallIn, updateIn } from '../helpers/update.js';

// skills add into an existing install (BR6, BR8; AC6).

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

/** A project with no stack profile (no package.json / pubspec.yaml), installed for `agents`. */
async function installed(agents: readonly Agent[], fixture: 'no-manifest' | 'bare' = 'no-manifest'): Promise<ProjectSetup> {
  const s = await setupProject(fixture);
  cleanup.push(s.root);
  await initAgents(s.projectDir, agents);
  return s;
}

async function addSkills(projectDir: string, names: string[]): Promise<number> {
  const out = createTestIo(projectDir);
  return runSkillsAdd({ cwd: projectDir, io: out.io, signal: new AbortController().signal, pkg: await pkgWith(), names, suggested: false });
}

interface InstallJson { packageVersion: string; files: { path: string; sha256: string }[]; skills?: string[] }
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const record = (dir: string): Promise<InstallJson> => readJson<InstallJson>(abs(dir, '.maestrokit/install.json'));
const exclude = async (dir: string): Promise<string[]> => excludeBlock(await readFile(await gitExcludePath(dir), 'utf8'));

/** Files of a folder, folder-relative POSIX, sorted. */
async function filesOf(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => toPosix(path.relative(dir, path.join(e.parentPath, e.name)))).sort();
}

describe('skills add rn-core (AC6, BR6)', () => {
  it('AC6: Claude install → .claude/skills/rn-core/ in installed form (all its files), in the record and the exclude block', async () => {
    const s = await installed(['claude']);
    expect(await addSkills(s.projectDir, ['rn-core'])).toBe(0);

    const src = await sourceSkill('rn-core');
    const srcDir = abs(REPO_ROOT, src.dir);
    const dest = abs(s.projectDir, '.claude/skills/rn-core');
    const installedText = await readFile(path.join(dest, 'SKILL.md'), 'utf8');
    expect(installedSkillMdMismatches(installedText, await readFile(path.join(srcDir, 'SKILL.md'), 'utf8'))).toEqual([]);
    expect(await filesOf(dest)).toEqual(await filesOf(srcDir));
    for (const f of (await filesOf(srcDir)).filter((f) => f !== 'SKILL.md')) {
      expect(await readFile(abs(dest, f), 'utf8'), f).toBe(await readFile(abs(srcDir, f), 'utf8'));
    }

    const rec = await record(s.projectDir);
    expect(rec.skills).toEqual(['rn-core']);
    expect(rec.files.map((f) => f.path)).toContain('.claude/skills/rn-core/SKILL.md');
    expect(await exclude(s.projectDir)).toContain('/.claude/skills/rn-core/');
  });

  // Changed for git-required init (BR2): init installs no stack skill, so the reference is the source skill, not an RN init.
  it('AC6: Codex install → .agents/skills/rn-core/ = the source files + agents/openai.yaml (implicit invocation off), no .claude/skills/rn-core', async () => {
    const s = await installed(['codex']);
    expect(await addSkills(s.projectDir, ['rn-core'])).toBe(0);
    const src = await sourceSkill('rn-core');
    const dest = abs(s.projectDir, '.agents/skills/rn-core');

    expect(await filesOf(dest)).toEqual([...src.files, 'agents/openai.yaml'].sort());
    for (const f of src.files.filter((x) => x !== 'SKILL.md')) {
      expect(await readFile(abs(dest, f), 'utf8'), f).toBe(await readFile(path.join(REPO_ROOT, ...src.dir.split('/'), ...f.split('/')), 'utf8'));
    }
    expect(await readFile(abs(dest, 'agents/openai.yaml'), 'utf8')).toMatch(/allow_implicit_invocation:\s*false/);
    expect(await exists(abs(s.projectDir, '.claude/skills/rn-core'))).toBe(false);
    expect((await record(s.projectDir)).skills).toEqual(['rn-core']);
    expect(await exclude(s.projectDir)).toContain('/.agents/skills/rn-core/');
  });

  it('AC6: update afterwards (from an older record) keeps rn-core unchanged and in the record', async () => {
    const s = await installed(['claude']);
    expect(await addSkills(s.projectDir, ['rn-core'])).toBe(0);
    const file = abs(s.projectDir, '.claude/skills/rn-core/SKILL.md');
    const before = await readFile(file, 'utf8');
    const recFile = abs(s.projectDir, '.maestrokit/install.json');
    const rec = await record(s.projectDir);
    await writeFile(recFile, `${JSON.stringify({ ...rec, packageVersion: '0.0.1' }, null, 2)}\n`); // force a real update

    const { result } = await updateIn(s.projectDir);
    const touched = [...result.updated, ...result.added, ...result.removed, ...result.kept, ...result.conflicts];
    expect(touched.filter((p) => p.includes('rn-core'))).toEqual([]);
    expect(await readFile(file, 'utf8')).toBe(before);
    expect((await record(s.projectDir)).skills).toEqual(['rn-core']);
    expect(await exclude(s.projectDir)).toContain('/.claude/skills/rn-core/');
  });

  it('AC6: uninstall removes the added skill and its exclude entry', async () => {
    const s = await installed(['claude']);
    expect(await addSkills(s.projectDir, ['rn-core'])).toBe(0);
    const excludePath = await gitExcludePath(s.projectDir);
    await uninstallIn(s.projectDir);
    expect(await exists(abs(s.projectDir, '.claude/skills/rn-core'))).toBe(false);
    const text = await readFile(excludePath, 'utf8').catch(() => '');
    expect(text).not.toContain('rn-core');
  });
});
