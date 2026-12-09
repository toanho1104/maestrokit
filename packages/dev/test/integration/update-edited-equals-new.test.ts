import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gitExcludePath } from '../helpers/git.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { removeDir, sha256Hex } from '../helpers/temp.js';
import { initWith, makeContent, mtimes, projectState, readRecord, skillMd, updateIn } from '../helpers/update.js';

// update: a file the user edited to exactly the newly shipped content is up to date, not "kept" (AC5, AC6).

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function content(files: Record<string, string>): Promise<string> {
  const root = await makeContent(files);
  cleanup.push(root);
  return root;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));

const V1 = {
  'commands/mk-a.md': '# a v1\n',
  'agents/x/mk-x.md': '# x v1\n',
  'shared/alpha/SKILL.md': skillMd('alpha', 'v1\n'),
  'shared/beta/SKILL.md': skillMd('beta', 'v1\n'),
};
const V2 = {
  'commands/mk-a.md': '# a v2\n',
  'agents/x/mk-x.md': '# x v2\n',
  'shared/alpha/SKILL.md': skillMd('alpha', 'v2\n'),
  'shared/beta/SKILL.md': skillMd('beta', 'v2\n'),
};
const CMD = '.claude/commands/mk-a.md';
const AGENT = '.claude/agents/mk-x.md';
const ALPHA = '.maestrokit/steps/alpha/SKILL.md';
const BETA = '.maestrokit/steps/beta/SKILL.md';

async function installedV1(): Promise<ProjectSetup> {
  const s = await setupProject('node-only');
  cleanup.push(s.root);
  await initWith(s.projectDir, { contentRoot: await content(V1), version: '0.1.0' });
  return s;
}
const shaOf = async (dir: string, rel: string): Promise<string | undefined> =>
  (await readRecord(dir)).files.find((f) => f.path === rel)?.sha256;

describe('update: edited to the new shipped content (AC5)', () => {
  it('AC5: not kept, no --force hint, disk untouched, record stores the shipped sha', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, CMD), V2['commands/mk-a.md']);
    const times = await mtimes(s.root);
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(result.kept).toEqual([]);
    expect(out.stdout()).not.toContain('kept (you changed it)');
    expect(out.stdout()).not.toContain('--force');
    expect(await readFile(abs(s.projectDir, CMD), 'utf8')).toBe(V2['commands/mk-a.md']);
    expect((await mtimes(s.root)).get('.claude/commands/mk-a.md')).toBe(times.get('.claude/commands/mk-a.md'));
    expect(await shaOf(s.projectDir, CMD)).toBe(sha256Hex(V2['commands/mk-a.md']));
  });

  it('AC5: the next update with the same CLI says "Already up to date" and writes nothing', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, CMD), V2['commands/mk-a.md']);
    const v2 = await content(V2);
    await updateIn(s.projectDir, { contentRoot: v2, version: '0.2.0' });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { result, out } = await updateIn(s.projectDir, { contentRoot: v2, version: '0.2.0' });
    expect(out.stdout()).toContain('Already up to date (maestrokit 0.2.0).');
    expect(result.upToDate).toBe(true);
    expect(result.kept).toEqual([]);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC5: next to a file edited to something else: only that one is kept and hinted', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, CMD), V2['commands/mk-a.md']);
    await writeFile(abs(s.projectDir, ALPHA), 'my own alpha\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(result.kept).toEqual([ALPHA]);
    expect(out.stdout()).toContain(`kept (you changed it): ${ALPHA}`);
    expect(out.stdout()).not.toContain(CMD);
    expect(await shaOf(s.projectDir, CMD)).toBe(sha256Hex(V2['commands/mk-a.md']));
  });

  it('AC5: a version bump alone (no other change) with an edited-equals-new file is a normal update, then up to date', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, AGENT), V2['agents/x/mk-x.md']);
    const only = { ...V1, 'agents/x/mk-x.md': V2['agents/x/mk-x.md'] };
    const root = await content(only);
    const first = await updateIn(s.projectDir, { contentRoot: root, version: '0.2.0' });
    expect(first.result.kept).toEqual([]);
    const second = await updateIn(s.projectDir, { contentRoot: root, version: '0.2.0' });
    expect(second.result.upToDate).toBe(true);
  });
});

describe('update: edited to something else stays kept (AC6)', () => {
  it('AC6: edited to neither old nor new → kept, listed with the hint, record keeps the old sha, every later update keeps it', async () => {
    const s = await installedV1();
    const oldSha = await shaOf(s.projectDir, BETA);
    await writeFile(abs(s.projectDir, BETA), 'my own beta\n');
    const v2 = await content(V2);
    const first = await updateIn(s.projectDir, { contentRoot: v2, version: '0.2.0' });
    expect(first.result.kept).toEqual([BETA]);
    expect(first.out.stdout()).toContain(`kept (you changed it): ${BETA}`);
    expect(first.out.stdout()).toContain('maestrokit update --force');
    expect(await readFile(abs(s.projectDir, BETA), 'utf8')).toBe('my own beta\n');
    expect(await shaOf(s.projectDir, BETA)).toBe(oldSha);
    const second = await updateIn(s.projectDir, { contentRoot: v2, version: '0.2.0' });
    expect(second.result.kept).toEqual([BETA]);
  });

  it('AC6: --force replaces it with the shipped file', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, BETA), 'my own beta\n');
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0', force: true });
    expect(result.kept).toEqual([]);
    expect(await readFile(abs(s.projectDir, BETA), 'utf8')).toBe(V2['shared/beta/SKILL.md']);
  });

  it('AC6: an edited file the new version no longer ships stays kept, listed as no longer shipped', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, BETA), 'my own beta\n');
    const { 'shared/beta/SKILL.md': _gone, ...V3 } = V2;
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V3), version: '0.2.0' });
    expect(result.kept).toEqual([BETA]);
    expect(out.stdout()).toContain('no longer shipped');
    expect(await readFile(abs(s.projectDir, BETA), 'utf8')).toBe('my own beta\n');
  });
});
