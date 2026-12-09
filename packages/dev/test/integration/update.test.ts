import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { gitExcludePath, gitStatus } from '../helpers/git.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { editManifest, exists, readJson, removeDir, REPO_ROOT, sha256Hex, writeText, type FixtureName } from '../helpers/temp.js';
import {
  addSkills, countOf, excludeBlock, initWith, makeContent, mtimes, projectState, readRecord, skillMd, updateIn, updateRejects,
} from '../helpers/update.js';
import { installedSkillMdMismatches } from '../helpers/skill-md.js';

// update / uninstall — `maestrokit update` (BR1–BR5, AC1–AC7).
// Older installs are simulated with an injected content root and package version, or by editing install.json.

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(fixture: FixtureName = 'node-only'): Promise<ProjectSetup> {
  const s = await setupProject(fixture);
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
const isCode = (e: unknown, code: string): boolean => e instanceof MaestroError && e.code === code;

/**
 * v1: one command, one agent, two skills (one file each, so file counts = item counts).
 * Changed for step skills out (BR1, BR5): `shared/<name>/` is a step skill → `.maestrokit/steps/<name>/`, copied as is;
 * these tests now drive update over step files (stack-skill folders: see step-files.test.ts and the real-package tests).
 */
const V1: Record<string, string> = {
  'commands/mk-a.md': '# a v1\n',
  'agents/x/mk-x.md': '# x v1\n',
  'shared/alpha/SKILL.md': skillMd('alpha', 'v1\n'),
  'shared/beta/SKILL.md': skillMd('beta', 'v1\n'),
};
/** v2: every v1 file changed, plus a new command and a new skill. */
const V2: Record<string, string> = {
  'commands/mk-a.md': '# a v2\n',
  'commands/mk-b.md': '# b v2\n',
  'agents/x/mk-x.md': '# x v2\n',
  'shared/alpha/SKILL.md': skillMd('alpha', 'v2\n'),
  'shared/beta/SKILL.md': skillMd('beta', 'v2\n'),
  'shared/gamma/SKILL.md': skillMd('gamma', 'v2\n'),
};
/** v3: like v2 without the beta skill and without new files. */
const V3: Record<string, string> = {
  'commands/mk-a.md': '# a v3\n',
  'agents/x/mk-x.md': '# x v3\n',
  'shared/alpha/SKILL.md': skillMd('alpha', 'v3\n'),
};
/** content-root path → installed project path */
const TARGET: Record<string, string> = {
  'commands/mk-a.md': '.claude/commands/mk-a.md',
  'commands/mk-b.md': '.claude/commands/mk-b.md',
  'agents/x/mk-x.md': '.claude/agents/mk-x.md',
  'shared/alpha/SKILL.md': '.maestrokit/steps/alpha/SKILL.md',
  'shared/beta/SKILL.md': '.maestrokit/steps/beta/SKILL.md',
  'shared/gamma/SKILL.md': '.maestrokit/steps/gamma/SKILL.md',
};

/** Installed text of a content file: step files (shared/) and the others are copied as is (step skills out BR1). */
const want = (v: Record<string, string>, src: string): string => {
  const t = v[src];
  if (t === undefined) throw new Error(`no ${src}`);
  return t;
};

/** Project installed from v1 as version 0.1.0. */
async function installedV1(): Promise<ProjectSetup> {
  const s = await project();
  await initWith(s.projectDir, { contentRoot: await content(V1), version: '0.1.0' });
  return s;
}

describe('update without an install (BR1, AC1)', () => {
  const MESSAGE = 'maestrokit is not installed here (no .maestrokit/install.json)';

  it('AC1: no .maestrokit/ → NOT_INSTALLED with the message and hint, exit code 1, nothing changed', async () => {
    const s = await project();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error } = await updateRejects(s.projectDir);
    expect(isCode(error, 'NOT_INSTALLED')).toBe(true);
    expect((error as MaestroError).message).toBe(MESSAGE);
    expect((error as MaestroError).hint).toBe('Run maestrokit init first.');
    expect((error as MaestroError).exitCode).toBe(1);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it('AC1: .maestrokit/ without install.json → NOT_INSTALLED, nothing changed', async () => {
    const s = await project();
    await writeText(abs(s.projectDir, '.maestrokit/knowledge/index.md'), '# mine\n');
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error } = await updateRejects(s.projectDir);
    expect(isCode(error, 'NOT_INSTALLED')).toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });

  it.each([
    ['not JSON', '{ not json'],
    ['JSON that is not a record', '{}\n'],
  ])('AC1: install.json %s → NOT_INSTALLED, nothing changed', async (_label, body) => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, '.maestrokit/install.json'), body);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const { error } = await updateRejects(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(isCode(error, 'NOT_INSTALLED')).toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});

describe('update replaces unchanged files (BR2, BR5, AC2)', () => {
  it('AC2: unchanged files → new version; new files added; record version and sha256 updated', async () => {
    const s = await installedV1();
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    for (const [src, target] of Object.entries(TARGET)) {
      if (V2[src] === undefined) continue;
      expect(await text(s.projectDir, target), target).toBe(want(V2, src));
    }
    const record = await readRecord(s.projectDir);
    expect(record.packageVersion).toBe('0.2.0');
    for (const [src, target] of Object.entries(TARGET)) {
      if (V2[src] === undefined) continue;
      expect(record.files.find((f) => f.path === target)?.sha256, target).toBe(sha256Hex(want(V2, src)));
    }
    expect(result.from).toBe('0.1.0');
    expect(result.to).toBe('0.2.0');
    expect(result.upToDate).toBe(false);
  });

  it('AC2: knowledge/, specs/, config.yml and verify-baseline.json are byte-identical after the update', async () => {
    const s = await installedV1();
    const kept = ['.maestrokit/knowledge/index.md', '.maestrokit/knowledge/modules/auth.md', '.maestrokit/specs/2026-01-01-x/requirements.md', '.maestrokit/verify-baseline.json'];
    for (const rel of kept) await writeText(abs(s.projectDir, rel), `# ${rel} (user)\n`);
    await writeFile(abs(s.projectDir, '.maestrokit/config.yml'), 'keepSpecs: 3\nlanguage: vi\n');
    const before = new Map<string, string>();
    for (const rel of [...kept, '.maestrokit/config.yml']) before.set(rel, await text(s.projectDir, rel));
    await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    for (const [rel, bytes] of before) expect(await text(s.projectDir, rel), rel).toBe(bytes);
  });

  it('AC2: stdout prints "<old> → <new> updated" and "N updated · N added · N removed" (no stack line)', async () => {
    const s = await installedV1();
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    const lines = out.stdout().replace(/\r\n/g, '\n').split('\n');
    expect(lines).toContain('✔ maestrokit 0.1.0 → 0.2.0 updated');
    // Changed for git-required init (BR2): the summary has no stack line.
    expect(lines.some((l) => l.trim().startsWith('Stack:'))).toBe(false);
    expect(lines).toContain('  4 updated · 2 added · 0 removed');
    expect(countOf(result.updated)).toBe(4);
    expect(countOf(result.added)).toBe(2);
    expect(countOf(result.removed)).toBe(0);
    expect(result.kept).toEqual([]);
    expect(result.conflicts).toEqual([]);
    expect(out.stdout()).not.toContain('kept (you changed it)');
  });

  it('AC2: the exclude block is rewritten with the new paths and git status stays clean', async () => {
    const s = await installedV1();
    await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    const block = excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'));
    // Changed for step skills out: step files are covered by /.maestrokit/, never listed one by one.
    expect(block).toContain('/.claude/commands/mk-b.md');
    expect(block.filter((l) => l === '/.claude/commands/mk-b.md')).toHaveLength(1);
    expect(block.filter((l) => l.includes('steps') || l.includes('/skills/'))).toEqual([]);
    expect((await readRecord(s.projectDir)).excludeEntries).toEqual(block);
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC2: an old record (fake packageVersion, an old skill file) of the real package → the file is replaced, version and sha updated', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    await addSkills(s.projectDir, ['rn-core']); // Changed for git-required init: stack skills come after init (learn step / skills add)
    // Changed for step skills out (BR4): mk-plan is no longer a .claude/skills/ folder; rn-core (a stack skill) is.
    const rel = '.claude/skills/rn-core/SKILL.md';
    const recordPath = abs(s.projectDir, '.maestrokit/install.json');
    const record = await readJson<{ packageVersion: string; files: { path: string; sha256: string }[] }>(recordPath);
    const old = '---\nname: rn-core\nversion: 0.0.1\n---\n# old rn-core skill\n';
    await writeFile(abs(s.projectDir, rel), old);
    record.packageVersion = '0.0.0-old';
    const entry = record.files.find((f) => f.path === rel);
    expect(entry, `${rel} is recorded`).toBeDefined();
    entry!.sha256 = sha256Hex(old);
    await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);

    const { result, out } = await updateIn(s.projectDir);
    const current = await readFile(path.join(REPO_ROOT, 'tech', 'frameworks', 'react-native', 'rn-core', 'SKILL.md'), 'utf8');
    // Changed for install rules (TEST-DISPUTE D3): the replacement is the trimmed form of the source (BR5), and the
    // record's sha is the sha of the installed file.
    const installed = await text(s.projectDir, rel);
    expect(installed).not.toBe(old);
    expect(installedSkillMdMismatches(installed, current)).toEqual([]);
    const after = await readRecord(s.projectDir);
    expect(after.packageVersion).toBe(result.to);
    expect(after.packageVersion).not.toBe('0.0.0-old');
    expect(after.files.find((f) => f.path === rel)?.sha256).toBe(sha256Hex(installed));
    expect(out.stdout()).toContain(`✔ maestrokit 0.0.0-old → ${result.to} updated`);
    expect(out.stdout()).toMatch(/^ {2}\d+ updated · 0 added · 0 removed$/m);
    expect(countOf(result.updated)).toBeGreaterThanOrEqual(1);
  });
});

describe('update keeps files the user changed (BR2, BR5, AC3)', () => {
  const EDITED = '.maestrokit/steps/alpha/SKILL.md';

  it('AC3: a user-edited skill file is kept and listed with the --force hint; the others are updated', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, EDITED), 'my own alpha\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(await text(s.projectDir, EDITED)).toBe('my own alpha\n');
    expect(await text(s.projectDir, '.claude/commands/mk-a.md')).toBe(V2['commands/mk-a.md']);
    expect(result.kept).toEqual([EDITED]);
    const lines = out.stdout().replace(/\r\n/g, '\n').split('\n');
    expect(lines).toContain(`  kept (you changed it): ${EDITED}`);
    expect(lines).toContain('Run maestrokit update --force to replace them.');
    expect(lines).toContain('  3 updated · 2 added · 0 removed');
  });

  it('AC3: --force replaces the user-edited file with the new version; nothing is listed as kept', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, EDITED), 'my own alpha\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0', force: true });
    expect(await text(s.projectDir, EDITED)).toBe(want(V2, 'shared/alpha/SKILL.md'));
    expect(result.kept).toEqual([]);
    expect(out.stdout()).not.toContain('kept (you changed it)');
    expect(out.stdout()).not.toContain('--force');
    expect((await readRecord(s.projectDir)).files.find((f) => f.path === EDITED)?.sha256).toBe(sha256Hex(want(V2, 'shared/alpha/SKILL.md')));
  });

  it('AC3: a deleted recorded file counts as unchanged and is added back', async () => {
    const s = await installedV1();
    await rm(abs(s.projectDir, EDITED));
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(await text(s.projectDir, EDITED)).toBe(want(V2, 'shared/alpha/SKILL.md'));
    expect(result.kept).toEqual([]);
  });
});

describe('update removes what the new version no longer ships (BR2, AC4)', () => {
  const BETA = '.maestrokit/steps/beta/SKILL.md';

  it('AC4: an unchanged skill the new set no longer has → its folder is removed and dropped from the record and exclude', async () => {
    const s = await installedV1();
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V3), version: '0.3.0' });
    expect(await exists(abs(s.projectDir, '.maestrokit/steps/beta'))).toBe(false);
    expect(countOf(result.removed)).toBe(1);
    expect(out.stdout().replace(/\r\n/g, '\n').split('\n')).toContain('  3 updated · 0 added · 1 removed');
    const record = await readRecord(s.projectDir);
    expect(record.files.some((f) => f.path.startsWith('.maestrokit/steps/beta/'))).toBe(false);
    expect(excludeBlock(await readFile(await gitExcludePath(s.projectDir), 'utf8'))).not.toContain('/.claude/skills/beta/');
    expect(await gitStatus(s.repoDir)).toEqual([]);
  });

  it('AC4: a changed skill the new set no longer has → kept and listed; not counted as removed', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, BETA), 'my own beta\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V3), version: '0.3.0' });
    expect(await text(s.projectDir, BETA)).toBe('my own beta\n');
    expect(result.kept).toEqual([BETA]);
    expect(countOf(result.removed)).toBe(0);
    expect(out.stdout()).toContain(`  kept (you changed it): ${BETA}`);
    expect(out.stdout()).toContain('Run maestrokit update --force to replace them.');
  });

  it('AC4: --force removes the changed skill the new set no longer has', async () => {
    const s = await installedV1();
    await writeFile(abs(s.projectDir, BETA), 'my own beta\n');
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(V3), version: '0.3.0', force: true });
    expect(await exists(abs(s.projectDir, '.maestrokit/steps/beta'))).toBe(false);
    expect(result.kept).toEqual([]);
    expect(countOf(result.removed)).toBe(1);
  });

  it('AC4: a user file inside a removed skill folder stays (the folder is not deleted while it holds user files)', async () => {
    const s = await installedV1();
    await writeText(abs(s.projectDir, '.maestrokit/steps/beta/my-notes.md'), 'mine\n');
    await updateIn(s.projectDir, { contentRoot: await content(V3), version: '0.3.0' });
    expect(await exists(abs(s.projectDir, BETA))).toBe(false);
    expect(await text(s.projectDir, '.maestrokit/steps/beta/my-notes.md')).toBe('mine\n');
  });
});

// Changed for git-required init (BR2, BR5): update reads no stack profile, so it no longer re-detects the stack. The old
// "expo added → the Expo skills are added, Stack: React Native (expo)" case is flipped; the settings guard keeps the script rule.
describe('update does not re-detect the stack (git-required init BR2, BR5)', () => {
  it('AC5: bare install, expo added to package.json → no skill added, record stack stays null, no Stack line', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    await editManifest(s.projectDir, (m) => {
      m.dependencies = { ...m.dependencies, expo: '~52.0.0' };
    });
    const { out } = await updateIn(s.projectDir);
    for (const name of ['expo-core', 'eas', 'expo-upgrade']) expect(await exists(abs(s.projectDir, `.claude/skills/${name}`)), name).toBe(false);
    const record = await readRecord(s.projectDir);
    expect(record.stack).toBeNull();
    expect(record.files.filter((f) => f.path.startsWith('.claude/skills/'))).toEqual([]);
    expect(out.stdout()).not.toContain('Stack:');
  });

  // Changed in stack-free core (accepted risk): a new rule comes from a new package.json `lint` script (`npm run lint`).
  // Still guards: user rule kept, no duplicate, recorded, git clean.
  it('AC5: a new allow rule (new lint script) is added to settings.local.json on update; a rule the user added is kept; git status clean', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    const settingsPath = abs(s.projectDir, '.claude/settings.local.json');
    const settings = await readJson<{ permissions: { allow: string[] } }>(settingsPath);
    settings.permissions.allow.push('Bash(make:*)');
    await writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
    await editManifest(s.projectDir, (m) => {
      m.dependencies = { ...m.dependencies, expo: '~52.0.0' };
      m.scripts = { lint: 'expo lint' };
    });
    await updateIn(s.projectDir);
    const allow = (await readJson<{ permissions: { allow: string[] } }>(settingsPath)).permissions.allow;
    expect(allow).toContain('Bash(npm run lint:*)');
    expect(allow).not.toContain('Bash(npx expo lint:*)');
    expect(allow).toContain('Bash(make:*)');
    expect(allow.filter((r) => r === 'Bash(npx maestrokit:*)')).toHaveLength(1);
    expect((await readRecord(s.projectDir)).settings?.added).toContain('Bash(npm run lint:*)');
    await expectOnlyManifestChanged(s);
  });
});
async function expectOnlyManifestChanged(s: ProjectSetup): Promise<void> {
  // package.json was edited by the test: only that file may show up
  expect((await gitStatus(s.repoDir)).map((l) => l.slice(3))).toEqual(['package.json']);
}

describe('update conflicts (BR3, AC6)', () => {
  it('AC6: a new file whose target exists but is not recorded → kept, listed as a conflict, not overwritten', async () => {
    const s = await installedV1();
    await writeText(abs(s.projectDir, '.claude/commands/mk-b.md'), 'my own b\n');
    await writeText(abs(s.projectDir, '.maestrokit/steps/gamma/SKILL.md'), 'my own gamma\n');
    const { result, out } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0' });
    expect(await text(s.projectDir, '.claude/commands/mk-b.md')).toBe('my own b\n');
    expect(await text(s.projectDir, '.maestrokit/steps/gamma/SKILL.md')).toBe('my own gamma\n');
    expect(result.conflicts).toContain('.claude/commands/mk-b.md');
    expect(result.conflicts.some((p: string) => p.startsWith('.maestrokit/steps/gamma'))).toBe(true);
    expect(out.all()).toContain('.claude/commands/mk-b.md');
    expect(out.all()).toContain('.maestrokit/steps/gamma');
    // the unchanged recorded files are still updated
    expect(await text(s.projectDir, '.claude/commands/mk-a.md')).toBe(V2['commands/mk-a.md']);
  });

  it('AC6: --force overwrites the conflicting files with the new version and records them', async () => {
    const s = await installedV1();
    await writeText(abs(s.projectDir, '.claude/commands/mk-b.md'), 'my own b\n');
    await writeText(abs(s.projectDir, '.maestrokit/steps/gamma/SKILL.md'), 'my own gamma\n');
    const { result } = await updateIn(s.projectDir, { contentRoot: await content(V2), version: '0.2.0', force: true });
    expect(await text(s.projectDir, '.claude/commands/mk-b.md')).toBe(V2['commands/mk-b.md']);
    expect(await text(s.projectDir, '.maestrokit/steps/gamma/SKILL.md')).toBe(want(V2, 'shared/gamma/SKILL.md'));
    expect(result.conflicts).toEqual([]);
    const record = await readRecord(s.projectDir);
    expect(record.files.find((f) => f.path === '.claude/commands/mk-b.md')?.sha256).toBe(sha256Hex(V2['commands/mk-b.md']!));
  });
});

describe('update when nothing changed (BR4, AC7)', () => {
  it('AC7: a second update → "Already up to date (maestrokit <v>)." and nothing is written (content and mtimes)', async () => {
    const s = await installedV1();
    const v2 = await content(V2);
    await updateIn(s.projectDir, { contentRoot: v2, version: '0.2.0' });
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const times = await mtimes(s.root, [excludePath]);
    const { result, out } = await updateIn(s.projectDir, { contentRoot: v2, version: '0.2.0' });
    expect(out.stdout()).toContain('Already up to date (maestrokit 0.2.0).');
    expect(out.stdout()).not.toContain('updated ·');
    expect(result.upToDate).toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await mtimes(s.root, [excludePath])).toEqual(times);
  });

  it('AC7: update right after init of the same package → "Already up to date", nothing written', async () => {
    const s = await project('bare');
    await initWith(s.projectDir);
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const times = await mtimes(s.root, [excludePath]);
    const { result, out } = await updateIn(s.projectDir);
    expect(out.stdout()).toContain(`Already up to date (maestrokit ${result.to}).`);
    expect(result.upToDate).toBe(true);
    expect(await projectState(s.root, excludePath)).toEqual(before);
    expect(await mtimes(s.root, [excludePath])).toEqual(times);
  });
});

describe('update interrupted before it starts (BR9)', () => {
  it('AC10: an aborted signal → rejects, nothing changed', async () => {
    const s = await installedV1();
    const excludePath = await gitExcludePath(s.projectDir);
    const before = await projectState(s.root, excludePath);
    const ac = new AbortController();
    ac.abort();
    const { error } = await updateRejects(s.projectDir, { contentRoot: await content(V2), version: '0.2.0', signal: ac.signal });
    expect(error).toBeInstanceOf(MaestroError);
    expect(await projectState(s.root, excludePath)).toEqual(before);
  });
});
