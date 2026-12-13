// Install for other agents: the tester preamble only where the tester is used, no sentence about Claude Code rule
// loading, the hide flag on Cursor stack skills, and the core skills of the detected stack after `init` (AC13–AC15).
import { realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { bodyOf, initAgents, parsedFrontmatter } from '../helpers/codex.js';
import { initIn, setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { FLUTTER_APP_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { exists, listTree, removeDir, type FixtureName } from '../helpers/temp.js';
import { addSkills } from '../helpers/update.js';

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
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(fixture: FixtureName = 'bare', options?: SetupOptions): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');
const NEXT_PKG = `${JSON.stringify({ name: 'web', private: true, dependencies: { next: '16.5.1', react: '19.0.0', 'react-dom': '19.0.0' } }, null, 2)}\n`;

const SKILLS_DIR: Record<string, string> = { codex: '.agents/skills', antigravity: '.agents/skills', cursor: '.cursor/skills' };
const TESTER_FLOWS = ['mk-feat', 'mk-fix'];
const FAST_FLOWS = ['mk-feat-fast', 'mk-fix-fast'];
const OTHER_FLOWS = ['mk-doc', 'mk-learn-deep', 'mk-learn-shallow'];

describe.each(['codex', 'antigravity', 'cursor'] as const)('AC13: %s flows', (agent) => {
  it('AC13: by flow name — preamble and rules pointer on mk-feat and mk-fix; the pointer only on the fast forms; neither on mk-doc and the learn flows', async () => {
    const s = await project();
    await initAgents(s.projectDir, [agent]);
    const flow = (f: string): Promise<string> => text(s.projectDir, `${SKILLS_DIR[agent]}/${f}/SKILL.md`);
    for (const f of TESTER_FLOWS) {
      const t = await flow(f);
      expect(t, f).toContain('⚠ tester not independent');
      expect(t, f).toContain('.maestrokit/steps/mk-rules.md');
    }
    for (const f of FAST_FLOWS) {
      const t = await flow(f);
      expect(t, `${f}: rules pointer`).toContain('.maestrokit/steps/mk-rules.md');
      expect(t, `${f}: tester preamble`).not.toContain('⚠ tester not independent');
      expect(t, `${f}: tester preamble`).not.toMatch(/Start mk-tester|spawn a generic subagent|invoke_subagent/);
    }
    for (const f of OTHER_FLOWS) {
      const t = await flow(f);
      expect(t, `${f}: tester preamble`).not.toContain('⚠ tester not independent');
      expect(t, `${f}: rules pointer`).not.toContain('.maestrokit/steps/mk-rules.md');
    }
  });

  it('AC13: no installed file keeps a sentence about Claude Code loading the rules', async () => {
    const s = await project();
    await initAgents(s.projectDir, [agent]);
    const tops = ['.agents', '.cursor', '.codex', '.maestrokit/steps'];
    for (const top of tops) {
      if (!(await exists(abs(s.projectDir, top)))) continue;
      for (const rel of (await listTree(abs(s.projectDir, top))).filter((r) => !r.endsWith('/') && r.endsWith('.md'))) {
        const t = await text(s.projectDir, `${top}/${rel}`);
        expect(t, `${top}/${rel}`).not.toMatch(/rules?[^.\n]*\bload(s|ed)? when the flow touches|load(s|ed)? when the flow touches/i);
        expect(t, `${top}/${rel}`).not.toMatch(/flow rules in `[^`]*` load/i);
      }
    }
  });
});

describe('AC14: stack skills for Cursor and Antigravity', () => {
  async function stackSkillDirs(dir: string, skillsDir: string): Promise<string[]> {
    return (await readdir(abs(dir, skillsDir), { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('mk-')).map((e) => e.name).sort();
  }

  it('AC14: Cursor — every installed stack skill carries disable-model-invocation: true', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    await addSkills(s.projectDir, ['rn-core', 'rn-testing', 'ts-core']);
    const names = await stackSkillDirs(s.projectDir, '.cursor/skills');
    expect(names).toEqual(expect.arrayContaining(['rn-core', 'rn-testing', 'ts-core']));
    for (const n of names) expect(parsedFrontmatter(await text(s.projectDir, `.cursor/skills/${n}/SKILL.md`))['disable-model-invocation'], n).toBe(true);
  });

  it('AC14: Cursor — the flag stays after update (it is part of the file)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    await addSkills(s.projectDir, ['rn-core']);
    const fm = parsedFrontmatter(await text(s.projectDir, '.cursor/skills/rn-core/SKILL.md'));
    expect(Object.keys(fm).sort()).toEqual(['description', 'disable-model-invocation', 'name']);
    expect(bodyOf(await text(s.projectDir, '.cursor/skills/rn-core/SKILL.md')).trim().length).toBeGreaterThan(100);
  });

  it('AC14: Antigravity — the stack skill frontmatter is as today (name and description only)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['antigravity']);
    await addSkills(s.projectDir, ['rn-core']);
    const fm = parsedFrontmatter(await text(s.projectDir, '.agents/skills/rn-core/SKILL.md'));
    expect(Object.keys(fm).sort()).toEqual(['description', 'name']);
  });
});

describe('AC15: a non-interactive init names the suggested stack skills', () => {
  const cases: [string, () => Promise<ProjectSetup>, string][] = [
    ['React Native (bare)', () => project('bare'), 'rn-core'],
    ['Flutter', () => project('no-manifest', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC, 'lib/main.dart': MAIN_DART } }), 'flutter-core'],
    ['Next.js', () => project('no-manifest', { files: { 'package.json': NEXT_PKG, 'app/page.tsx': 'export default function Page() { return null; }\n' } }), 'nextjs-core'],
  ];
  it.each(cases)('AC15: %s → one line names the suggested skills and `skills add --suggested`', async (_label, make, core) => {
    const s = await make();
    const { out } = await initIn(s.projectDir);
    const hits = out.all().split('\n').filter((l) => l.includes('skills add --suggested'));
    expect(hits, out.all()).toHaveLength(1);
    expect(hits[0]).toContain(core);
    expect(hits[0]).toContain('npx maestrokit');
  });

  it('AC15: init still installs no stack skill on its own', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    expect(await exists(abs(s.projectDir, '.claude/skills/rn-core/SKILL.md'))).toBe(false);
  });

  it('AC15: a project with no detected stack prints no suggestion line', async () => {
    const s = await project('node-only');
    const { out } = await initIn(s.projectDir);
    expect(out.all()).not.toContain('skills add --suggested');
  });
});
