import path from 'node:path';
import { execa } from 'execa';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkSkillVersions, latestReleaseTag } from '@maestrokit/core/checks/skill-versions.js';
import { git, gitCommitAll, gitInit } from '../helpers/git.js';
import { makeTempDir, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';

describe('latestReleaseTag (A4)', () => {
  it.each([
    [[], null],
    [['release-1', 'vX', 'v1'], null],
    [['v1.0.0', 'v1.10.0', 'v1.2.0'], 'v1.10.0'],
    [['v1.0.0', 'v1.1.0-next.1'], 'v1.1.0-next.1'],
    [['v1.1.0-next.2', 'v1.1.0', 'v1.1.0-next.10'], 'v1.1.0'],
    [['v0.1.0-next.2', 'v0.1.0-next.10'], 'v0.1.0-next.10'],
    [['foo', 'v2.0.0', 'v10.0.0-rc.1'], 'v10.0.0-rc.1'],
  ])('TC-V1: %j → %s', (tags, expected) => {
    expect(latestReleaseTag(tags)).toBe(expected);
  });
});

describe('checkSkillVersions on temp repos (AC32, AC33)', () => {
  let repo: string;
  const roleSkill = (name: string, version?: string, body = 'body'): string =>
    `---\nname: ${name}\ndescription: test skill\nkind: role\ntier: 1\n${version === undefined ? '' : `version: ${version}\n`}---\n# ${name}\n${body}\n`;
  const libSkill = (name: string, version: string): string =>
    `---\nname: ${name}\ndescription: lib\nkind: lib\ntier: 3\nversion: ${version}\necosystem: npm\nlibraries: [${name}]\nversion_range: ">=1 <2"\n---\n# ${name}\n`;
  const alpha = (): string => path.join(repo, 'shared', 'alpha', 'SKILL.md');

  beforeEach(async () => {
    repo = await makeTempDir();
    await gitInit(repo);
    await writeText(alpha(), roleSkill('alpha', '1.0.0'));
    await writeText(path.join(repo, 'shared', 'alpha', 'references', 'notes.md'), 'notes\n');
    await writeText(path.join(repo, 'agents', 'qa', 'skills', 'gamma', 'SKILL.md'), roleSkill('gamma', '1.0.0'));
    await writeText(path.join(repo, 'tech', 'libraries', 'npm', 'beta', 'SKILL.md'), libSkill('beta', '1.0.0'));
    await gitCommitAll(repo, 'skills');
  });
  afterEach(async () => {
    await removeDir(repo);
  });

  it('TC-V2 (AC33): no tag and all versions valid → passes, format check only', async () => {
    const report = await checkSkillVersions(repo);
    expect(report).toEqual({ tag: null, checked: 3, problems: [] });
  });

  it('TC-V3 (AC33): missing version → missing-version naming the skill', async () => {
    await writeText(alpha(), roleSkill('alpha'));
    const report = await checkSkillVersions(repo);
    expect(report.problems).toEqual([{ kind: 'missing-version', skill: 'alpha', dir: 'shared/alpha' }]);
  });

  it.each([['1.0'], ['v1.0.0'], ['latest']])('TC-V4 (AC33): version %j → invalid-version', async (v) => {
    await writeText(alpha(), roleSkill('alpha', v));
    const report = await checkSkillVersions(repo);
    expect(report.problems).toEqual([{ kind: 'invalid-version', skill: 'alpha', dir: 'shared/alpha' }]);
  });

  describe('with a release tag', () => {
    beforeEach(async () => {
      await git(repo, ['tag', 'v0.1.0']);
    });

    it('TC-V5: nothing changed since the tag → passes', async () => {
      const report = await checkSkillVersions(repo);
      expect(report.tag).toBe('v0.1.0');
      expect(report.problems).toEqual([]);
    });

    it('TC-V6 (AC32): SKILL.md changed in the working tree, version equal → not-bumped', async () => {
      await writeText(alpha(), roleSkill('alpha', '1.0.0', 'new rule'));
      const report = await checkSkillVersions(repo);
      expect(report.problems).toEqual([
        { kind: 'not-bumped', skill: 'alpha', dir: 'shared/alpha', released: '1.0.0', current: '1.0.0', tag: 'v0.1.0' },
      ]);
    });

    it('TC-V7 (AC32): a references/ file changed and committed, version equal → not-bumped', async () => {
      await writeText(path.join(repo, 'shared', 'alpha', 'references', 'notes.md'), 'changed\n');
      await gitCommitAll(repo, 'change refs');
      const report = await checkSkillVersions(repo);
      expect(report.problems.map((p) => [p.kind, p.skill])).toEqual([['not-bumped', 'alpha']]);
    });

    it('TC-V8 (AC32): version lowered → not-bumped', async () => {
      await writeText(alpha(), roleSkill('alpha', '0.9.0', 'x'));
      const report = await checkSkillVersions(repo);
      expect(report.problems.map((p) => [p.kind, p.skill])).toEqual([['not-bumped', 'alpha']]);
    });

    it.each([['1.0.1'], ['1.1.0'], ['2.0.0']])('TC-V9 (AC32): changed and bumped to %s → passes', async (v) => {
      await writeText(alpha(), roleSkill('alpha', v, 'new rule'));
      expect((await checkSkillVersions(repo)).problems).toEqual([]);
    });

    it('TC-V10: a skill added after the tag needs no bump', async () => {
      await writeText(path.join(repo, 'shared', 'delta', 'SKILL.md'), roleSkill('delta', '1.0.0'));
      const report = await checkSkillVersions(repo);
      expect(report.checked).toBe(4);
      expect(report.problems).toEqual([]);
    });

    it('TC-V11: files outside skill dirs do not count', async () => {
      await writeText(path.join(repo, 'tech', 'libraries', 'README.md'), 'changed\n');
      await writeText(path.join(repo, 'docs', 'x.md'), 'x\n');
      expect((await checkSkillVersions(repo)).problems).toEqual([]);
    });
  });

  it('TC-V12: released without a version (treated as 0.0.0) and now 1.0.0 → passes', async () => {
    await writeText(alpha(), roleSkill('alpha'));
    await gitCommitAll(repo, 'no version');
    await git(repo, ['tag', 'v0.0.1']);
    await writeText(alpha(), roleSkill('alpha', '1.0.0', 'changed'));
    expect((await checkSkillVersions(repo)).problems).toEqual([]);
  });

  it('TC-V13: the highest semver tag is the baseline, not the newest', async () => {
    await git(repo, ['tag', 'v1.0.0']);
    await writeText(alpha(), roleSkill('alpha', '1.0.1', 'later'));
    await gitCommitAll(repo, 'later');
    await git(repo, ['tag', 'v0.9.0']);
    const report = await checkSkillVersions(repo);
    expect(report.tag).toBe('v1.0.0');
    expect(report.problems).toEqual([]);
  });
});

describe('check:skills script on this repo (AC31, AC33)', () => {
  it('TC-V14: exits 0 on the repo content (all 33 skills have a valid version)', async () => {
    const result = await execa(process.execPath, ['--import', 'tsx', path.join('scripts', 'check-skill-versions.ts')], {
      cwd: REPO_ROOT,
      reject: false,
    });
    expect(result.exitCode, `${result.stdout}\n${result.stderr}`).toBe(0);
  });
});

describe('checkSkillVersions: a tag family per package (AC5)', () => {
  let repo: string;
  const skill = (version: string, body = 'body'): string => `---\nname: alpha\ndescription: test skill\nkind: role\ntier: 1\nversion: ${version}\n---\n# alpha\n${body}\n`;
  const pkgJson = (name: string): string => `${JSON.stringify({ name, version: '0.0.0' })}\n`;
  const alpha = (): string => path.join(repo, 'shared', 'alpha', 'SKILL.md');
  async function setup(name: string, tags: readonly string[]): Promise<void> {
    repo = await makeTempDir();
    await gitInit(repo);
    await writeText(path.join(repo, 'package.json'), pkgJson(name));
    await writeText(alpha(), skill('1.0.0'));
    await gitCommitAll(repo, 'skills');
    for (const t of tags) await git(repo, ['tag', t]);
    await writeText(alpha(), skill('1.0.0', 'changed rule'));
  }
  afterEach(async () => {
    await removeDir(repo);
  });

  it('AC5: the vibe package compares against its own highest maestrokit-vibe@ tag, not a v tag', async () => {
    await setup('maestrokit-vibe', ['v9.0.0', 'maestrokit-vibe@0.1.0-beta.2', 'maestrokit-vibe@0.1.0-beta.10']);
    const report = await checkSkillVersions(repo);
    expect(report.tag).toBe('maestrokit-vibe@0.1.0-beta.10');
    expect(report.problems).toMatchObject([{ kind: 'not-bumped', skill: 'alpha', tag: 'maestrokit-vibe@0.1.0-beta.10' }]);
  });

  it('AC5: the dev package compares against its highest v tag and ignores maestrokit-vibe@ tags', async () => {
    await setup('maestrokit', ['v0.1.0', 'v0.2.0', 'maestrokit-vibe@9.0.0']);
    const report = await checkSkillVersions(repo);
    expect(report.tag).toBe('v0.2.0');
    expect(report.problems).toMatchObject([{ kind: 'not-bumped', tag: 'v0.2.0' }]);
  });

  it('AC5: the vibe package with only v tags has no tag: format check only, a changed skill passes', async () => {
    await setup('maestrokit-vibe', ['v0.1.0', 'v0.2.0']);
    expect(await checkSkillVersions(repo)).toEqual({ tag: null, checked: 1, problems: [] });
  });

  it('AC5: a repo whose package.json is not the vibe package keeps today\'s v* behaviour', async () => {
    await setup('some-other-name', ['v1.0.0']);
    expect((await checkSkillVersions(repo)).tag).toBe('v1.0.0');
  });
});
