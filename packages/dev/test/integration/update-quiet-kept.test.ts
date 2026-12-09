import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initAgents } from '../helpers/codex.js';
import { gitExcludePath } from '../helpers/git.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { exists, readJson, removeDir, sha256Hex } from '../helpers/temp.js';
import { initWith, makeContent, projectState, readRecord, skillMd, updateIn } from '../helpers/update.js';

// `update` stays quiet about a file the user edited when this version ships the same content for it as the install did:
// the file is not listed as kept and gets no --force hint. A file this version changes is still kept and listed.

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
async function content(files: Record<string, string>): Promise<string> {
  const root = await makeContent(files);
  cleanup.push(root);
  return root;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');
const lines = (s: string): string[] => s.replace(/\r\n/g, '\n').split('\n');
const HINT = 'Run maestrokit update --force to replace them.';
const keptLine = (rel: string): string => `  kept (you changed it): ${rel}`;

/** v1 content: a command, an agent, two step skills. */
const V1: Record<string, string> = {
  'commands/mk-a.md': '# a v1\n',
  'agents/x/mk-x.md': '# x v1\n',
  'shared/alpha/SKILL.md': skillMd('alpha', 'v1\n'),
  'shared/beta/SKILL.md': skillMd('beta', 'v1\n'),
};
/** v2: the agent and the beta skill ship the same content as v1; the command and alpha change. */
const V2: Record<string, string> = {
  ...V1,
  'commands/mk-a.md': '# a v2\n',
  'shared/alpha/SKILL.md': skillMd('alpha', 'v2\n'),
};
/** v3: like v2 without the beta skill. */
const { 'shared/beta/SKILL.md': _dropped, ...V3 } = V2;

const AGENT = '.claude/agents/mk-x.md'; // same content in v1 and v2
const BETA = '.maestrokit/steps/beta/SKILL.md'; // same content in v1 and v2, gone in v3
const ALPHA = '.maestrokit/steps/alpha/SKILL.md'; // changed in v2
const MINE = '# my own x\n';

async function installedV1(): Promise<ProjectSetup> {
  const s = await project();
  await initWith(s.projectDir, { contentRoot: await content(V1), version: '0.1.0' });
  return s;
}
const recordedSha = async (dir: string, rel: string): Promise<string | undefined> =>
  (await readRecord(dir)).files.find((f) => f.path === rel)?.sha256;

describe('an edited file this version ships unchanged is kept silently', () => {
  it('AC1: version bump, agent file edited, same shipped content → file unchanged, not kept, no kept line, no hint, old sha', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, AGENT), MINE);
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(await text(s.projectDir, AGENT)).toBe(MINE);
    expect(result.kept).toEqual([]);
    expect(out.stdout()).not.toContain('kept (you changed it)');
    expect(out.stdout()).not.toContain('--force');
    expect(await recordedSha(s.projectDir, AGENT)).toBe(sha256Hex(V1['agents/x/mk-x.md']!));
  });

  it('AC1: a step skill edited, same shipped content → not in summary.kept and no line for it', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, BETA), 'my own beta\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(await text(s.projectDir, BETA)).toBe('my own beta\n');
    expect(result.kept).toEqual([]);
    expect(lines(out.stdout())).not.toContain(keptLine(BETA));
    expect(lines(out.stdout())).not.toContain(HINT);
  });

  it('AC1: same version, other files changed, edited file ships the same → not kept, no hint', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, AGENT), MINE);
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.1.0' });
    expect(result.upToDate).toBe(false);
    expect(await text(s.projectDir, AGENT)).toBe(MINE);
    expect(result.kept).toEqual([]);
    expect(lines(out.stdout())).not.toContain(HINT);
    expect(await recordedSha(s.projectDir, AGENT)).toBe(sha256Hex(V1['agents/x/mk-x.md']!));
  });

  it('AC1: real package, Cursor tester model edited, older packageVersion in the record → not listed, no hint', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['cursor']);
    const rel = '.cursor/agents/mk-tester.md';
    const before = await text(s.projectDir, rel);
    expect(before).toContain('model: inherit');
    const edited = before.replace('model: inherit', 'model: gpt-5');
    await writeFile(abs(s.projectDir, rel), edited);
    const recordPath = abs(s.projectDir, '.maestrokit/install.json');
    const record = await readJson<{ packageVersion: string }>(recordPath);
    record.packageVersion = '0.0.1';
    await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);
    const { result, out } = await updateIn(s.projectDir);
    expect(await text(s.projectDir, rel)).toBe(edited);
    expect(result.kept).toEqual([]);
    expect(out.stdout()).not.toContain('kept (you changed it)');
    expect(lines(out.stdout())).not.toContain(HINT);
    expect(await recordedSha(s.projectDir, rel)).toBe(sha256Hex(before));
  });
});

describe('an edited file this version changes is kept and listed as before', () => {
  it('AC2: edited file the version changes → kept, listed, --force hint', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, ALPHA), 'my own alpha\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(await text(s.projectDir, ALPHA)).toBe('my own alpha\n');
    expect(result.kept).toEqual([ALPHA]);
    expect(lines(out.stdout())).toContain(keptLine(ALPHA));
    expect(lines(out.stdout())).toContain(HINT);
    expect(await recordedSha(s.projectDir, ALPHA)).toBe(sha256Hex(V1['shared/alpha/SKILL.md']!));
  });

  it('AC2: one edited file changed by the version and one shipped the same → only the changed one is listed', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, ALPHA), 'my own alpha\n');
    await writeFile(abs(s.projectDir, AGENT), MINE);
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(result.kept).toEqual([ALPHA]);
    expect(lines(out.stdout())).toContain(keptLine(ALPHA));
    expect(lines(out.stdout())).not.toContain(keptLine(AGENT));
    expect(lines(out.stdout())).toContain(HINT);
    expect(await text(s.projectDir, AGENT)).toBe(MINE);
  });
});

describe('--force still replaces every edited file', () => {
  it('AC3: --force replaces an edited file shipped with the same content; the record has the shipped sha', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, AGENT), MINE);
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0', force: true });
    expect(await text(s.projectDir, AGENT)).toBe(V2['agents/x/mk-x.md']);
    expect(result.kept).toEqual([]);
    expect(await recordedSha(s.projectDir, AGENT)).toBe(sha256Hex(V2['agents/x/mk-x.md']!));
  });
});

describe('an edited file this version no longer ships is kept and listed as before', () => {
  it('AC4: edited file no longer shipped → kept, listed, hint, no-longer-shipped note', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, BETA), 'my own beta\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V3), version: '0.3.0' });
    expect(await text(s.projectDir, BETA)).toBe('my own beta\n');
    expect(result.kept).toEqual([BETA]);
    expect(lines(out.stdout())).toContain(keptLine(BETA));
    expect(lines(out.stdout())).toContain(HINT);
    expect(out.stdout()).toContain('no longer shipped');
  });

  it('AC4: with an edited file shipped the same alongside → only the no-longer-shipped one is listed', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, BETA), 'my own beta\n');
    await writeFile(abs(s.projectDir, AGENT), MINE);
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V3), version: '0.3.0' });
    expect(result.kept).toEqual([BETA]);
    expect(lines(out.stdout())).not.toContain(keptLine(AGENT));
    expect(await exists(abs(s.projectDir, BETA))).toBe(true);
  });
});

describe('same version with only quiet edited files', () => {
  it('AC5: same version and content, an edited file shipped the same → "Already up to date", nothing written', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, AGENT), MINE);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V1), version: '0.1.0' });
    expect(out.stdout()).toContain('Already up to date (maestrokit 0.1.0).');
    expect(out.stdout()).not.toContain('--force');
    expect(result.upToDate).toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});
