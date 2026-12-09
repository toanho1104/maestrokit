import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkSkillVersions } from '@maestrokit/core/checks/skill-versions.js';
import { git, gitCommitAll, gitInit } from '../helpers/git.js';
import { makeTempDir, removeDir, writeText } from '../helpers/temp.js';

// Monorepo layout (spec Risks): the latest release tag was made when the package was the repository root
// (skills at `shared/…`, `agents/…`, `tech/…`); the package now sits in `packages/dev/`. The check must compare each
// skill with its old place in the tag, not report every skill as new or as changed.
const TAG = 'v0.1.0';
const skill = (name: string, version: string, body = 'body'): string =>
  `---\nname: ${name}\ndescription: test skill\nkind: role\ntier: 1\nversion: ${version}\n---\n# ${name}\n${body}\n`;

describe('checkSkillVersions when the latest tag predates the move to packages/dev', () => {
  let repo = '';
  let pkg = '';
  const inPkg = (rel: string): string => path.join(pkg, ...rel.split('/'));

  beforeEach(async () => {
    repo = await makeTempDir('mk-skills-moved-');
    await gitInit(repo);
    // Released layout: the package is the repository root.
    await writeText(path.join(repo, 'shared', 'alpha', 'SKILL.md'), skill('alpha', '1.0.0'));
    await writeText(path.join(repo, 'shared', 'alpha', 'references', 'notes.md'), 'notes\n');
    await writeText(path.join(repo, 'agents', 'qa', 'skills', 'gamma', 'SKILL.md'), skill('gamma', '1.2.0'));
    await writeText(path.join(repo, 'tech', 'frameworks', 'fake', 'delta', 'SKILL.md'), skill('delta', '2.0.0'));
    await writeText(path.join(repo, 'package.json'), '{"name":"maestrokit","version":"0.1.0"}\n');
    await gitCommitAll(repo, 'release');
    await git(repo, ['tag', TAG]);
    // The move: same files, now under packages/dev.
    pkg = path.join(repo, 'packages', 'dev');
    await mkdir(pkg, { recursive: true });
    for (const top of ['shared', 'agents', 'tech', 'package.json']) await rename(path.join(repo, top), path.join(pkg, top));
    await writeText(path.join(repo, 'package.json'), '{"name":"workspace","private":true,"workspaces":["packages/*"]}\n');
    await gitCommitAll(repo, 'move the package to packages/dev');
  });
  afterEach(async () => {
    await removeDir(repo);
  });

  it('N10: skills only moved since the tag → compared with the tag, no problem', async () => {
    const report = await checkSkillVersions(pkg);
    expect(report).toEqual({ tag: TAG, checked: 3, problems: [] });
  });

  it.each([
    ['SKILL.md changed, not committed', 'SKILL.md', skill('alpha', '1.0.0', 'new rule'), false],
    ['a references/ file changed and committed', 'references/notes.md', 'notes, changed\n', true],
  ])('N10: %s, version equal → not-bumped against the version in the tag', async (_label, rel, text, commit) => {
    await writeText(inPkg(`shared/alpha/${rel}`), text);
    if (commit) await gitCommitAll(repo, 'change a skill');
    const report = await checkSkillVersions(pkg);
    expect(report.problems).toEqual([
      { kind: 'not-bumped', skill: 'alpha', dir: 'shared/alpha', released: '1.0.0', current: '1.0.0', tag: TAG },
    ]);
  });

  it('N10: a changed skill with a higher version → no problem', async () => {
    await writeText(inPkg('shared/alpha/SKILL.md'), skill('alpha', '1.0.1', 'new rule'));
    await writeText(inPkg('shared/alpha/references/notes.md'), 'notes, changed\n');
    await gitCommitAll(repo, 'change and bump a skill');
    const report = await checkSkillVersions(pkg);
    expect(report.problems).toEqual([]);
  });

  it.each([
    ['not committed', false],
    ['committed', true],
  ])('N10: a file added to a released skill (%s), version equal → not-bumped', async (_label, commit) => {
    await writeText(inPkg('agents/qa/skills/gamma/references/extra.md'), 'extra\n');
    if (commit) await gitCommitAll(repo, 'add a reference');
    const report = await checkSkillVersions(pkg);
    expect(report.problems).toEqual([
      { kind: 'not-bumped', skill: 'gamma', dir: 'agents/qa/skills/gamma', released: '1.2.0', current: '1.2.0', tag: TAG },
    ]);
  });

  it('N10: a file removed from a released skill, version equal → not-bumped', async () => {
    await rm(inPkg('shared/alpha/references/notes.md'));
    const report = await checkSkillVersions(pkg);
    expect(report.problems).toEqual([
      { kind: 'not-bumped', skill: 'alpha', dir: 'shared/alpha', released: '1.0.0', current: '1.0.0', tag: TAG },
    ]);
  });

  it('F4: an ignored file in a released skill folder is not a change', async () => {
    await writeText(path.join(repo, '.gitignore'), '.DS_Store\n');
    await writeText(inPkg('shared/alpha/.DS_Store'), 'os file\n');
    await writeText(inPkg('shared/alpha/references/.DS_Store'), 'os file\n');
    const report = await checkSkillVersions(pkg);
    expect(report.problems).toEqual([]);
  });

  it('N10: a skill added after the move needs no bump', async () => {
    await writeText(inPkg('shared/omega/SKILL.md'), skill('omega', '0.1.0'));
    const report = await checkSkillVersions(pkg);
    expect(report).toEqual({ tag: TAG, checked: 4, problems: [] });
  });
});
