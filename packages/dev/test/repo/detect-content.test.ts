import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { SkillFrontmatterSchema } from '@maestrokit/core/schemas/skill.js';
import { sourceSkills } from '../helpers/content.js';
import { STACK_SKILLS } from '../helpers/detect-repo.js';
import { gitCommitAll, gitInit } from '../helpers/git.js';
import { skillMdParts } from '../helpers/skill-md.js';
import { repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';

// `detect:` in the stack skills' frontmatter (BR4; AC5). Checked independently of src/ where possible.

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const keysWithin = (o: Record<string, unknown>, allowed: readonly string[]): boolean => Object.keys(o).every((k) => allowed.includes(k));

/** Problems of one `detect:` value (empty = valid), per the three rule shapes of BR4. */
function detectProblems(detect: unknown): string[] {
  if (!Array.isArray(detect) || detect.length === 0) return ['detect is not a non-empty list'];
  const bad: string[] = [];
  detect.forEach((rule: unknown, i) => {
    if (!isObject(rule)) return void bad.push(`rule ${i} is not a mapping`);
    if ('files' in rule) {
      const files = rule.files;
      const okFiles = Array.isArray(files) && files.length > 0 && files.every((f) => typeof f === 'string' && f !== '');
      const share = rule.min_share;
      const okShare = share === undefined || (typeof share === 'number' && share >= 0 && share <= 100);
      if (!okFiles || !okShare || !keysWithin(rule, ['files', 'min_share'])) bad.push(`rule ${i}: bad files rule`);
    } else if (rule.manifest === 'package.json') {
      if (typeof rule.dependency !== 'string' || rule.dependency === '' || !keysWithin(rule, ['manifest', 'dependency'])) bad.push(`rule ${i}: bad package.json rule`);
    } else if (rule.manifest === 'pubspec.yaml') {
      const okPlugin = rule.not_plugin === undefined || typeof rule.not_plugin === 'boolean';
      if (rule.sdk !== 'flutter' || !okPlugin || !keysWithin(rule, ['manifest', 'sdk', 'not_plugin'])) bad.push(`rule ${i}: bad pubspec.yaml rule`);
    } else bad.push(`rule ${i}: unknown rule`);
  });
  return bad;
}

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});

const coreSkill = (name: string, detect: string): string =>
  `---\nname: ${name}\ndescription: test stack skill\nkind: core\ntier: 1\nversion: 1.0.0\ndetect:\n${detect}---\n# ${name}\n`;

describe('detect: in the stack skills (AC5, BR4)', () => {
  it('AC5: every stack skill in tech/ has a valid, non-empty detect: (and the schema accepts it)', async () => {
    const stack = (await sourceSkills()).filter((s) => s.dir.startsWith('tech/') && !s.dir.startsWith('tech/libraries/'));
    expect(stack.map((s) => s.name).sort()).toEqual([...STACK_SKILLS]);
    const problems: string[] = [];
    for (const s of stack) {
      const parts = skillMdParts(await readFile(path.join(REPO_ROOT, ...s.dir.split('/'), 'SKILL.md'), 'utf8'));
      for (const p of detectProblems(parts?.data.detect)) problems.push(`${s.name}: ${p}`);
      if (!SkillFrontmatterSchema.safeParse(parts?.data).success) problems.push(`${s.name}: schema rejects the frontmatter`);
    }
    expect(problems).toEqual([]);
  });

  it.each([
    ['files is not a list', { files: '.ts' }],
    ['unknown manifest', { manifest: 'Gemfile', dependency: 'rails' }],
  ])('AC5: the skill schema rejects a bad detect: rule (%s)', (_label, rule) => {
    const fm = { name: 'x-core', description: 'd', kind: 'core', tier: 1, version: '1.0.0', detect: [rule] };
    expect(SkillFrontmatterSchema.safeParse(fm).success).toBe(false);
  });

  it('AC5: the skill check (npm run check:skills) fails on a stack skill with a bad detect:, naming it', async () => {
    const repo = await makeTempDir('mk-detect-check-');
    cleanup.push(repo);
    await gitInit(repo);
    await writeText(path.join(repo, 'tech', 'frameworks', 'foo', 'foo-core', 'SKILL.md'), coreSkill('foo-core', '  - files: .ts\n'));
    await writeText(path.join(repo, 'tech', 'languages', 'bar', 'bar-core', 'SKILL.md'), coreSkill('bar-core', '  - files: [.bar]\n    min_share: 10\n'));
    await gitCommitAll(repo, 'skills');
    const loader = pathToFileURL(repoPath('node_modules/tsx/dist/loader.mjs')).href;
    const r = await execa(process.execPath, ['--import', loader, path.join(REPO_ROOT, 'scripts', 'check-skill-versions.ts')], { cwd: repo, reject: false });
    expect(r.exitCode, `${r.stdout}\n${r.stderr}`).not.toBe(0);
    expect(`${r.stdout}\n${r.stderr}`).toContain('foo-core');
  });
});
