import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { hasRootFile, repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

// scripts/sync-public.mjs with the vibe package: exported from the commit that adds it (AC3), a tag per package (AC4).
// The old-layout and move cases stay in sync-public-move.test.ts and must keep passing unchanged.
const SCRIPT = 'scripts/sync-public.mjs';
interface Tag { tag: string; version: string; notes?: string }
interface SyncModule {
  PUBLIC_PATHS: string[];
  sync: (o: { src: string; pub: string; dryRun?: boolean; log?: (line: string) => void }) => Tag[];
}
const syncModule = async (): Promise<SyncModule> => (await import(pathToFileURL(repoPath(SCRIPT)).href)) as SyncModule;

const GIT = ['-c', 'user.name=maestrokit-test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];
async function git(cwd: string, args: readonly string[], date?: string): Promise<string> {
  const env = date === undefined ? {} : { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  return (await execa('git', [...GIT, ...args], { cwd, env })).stdout;
}
async function write(root: string, rel: string, text: string): Promise<void> {
  const file = path.join(root, ...rel.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}
const commitAll = async (dir: string, message: string, date: string): Promise<void> => {
  await git(dir, ['add', '-A']);
  await git(dir, ['commit', '-q', '-m', message], date);
};
const tree = async (dir: string, rev: string): Promise<string[]> => (await git(dir, ['ls-tree', '-r', '--name-only', rev])).split('\n').filter(Boolean).sort();
const D = (day: number): string => `2026-02-0${day}T00:00:00Z`;
const pkg = (name: string, version: string): string => `${JSON.stringify({ name, version })}\n`;
const changelog = (title: string, version: string, note: string): string => `# ${title}\n\n## ${version}\n\n### Minor Changes\n\n- ${note}\n`;

const BASE: Record<string, string> = {
  'package.json': '{"name":"maestrokit-workspace","private":true,"workspaces":["packages/*"]}\n',
  'package-lock.json': '{"lockfileVersion":3}\n',
  'README.md': '# ws\n',
  'tsconfig.json': '{}\n',
  'packages/core/package.json': pkg('@maestrokit/core', '0.0.0'),
  'packages/core/src/a.ts': 'export {};\n',
  'packages/dev/package.json': pkg('maestrokit', '0.1.0-beta.2'),
  'packages/dev/CHANGELOG.md': changelog('maestrokit', '0.1.0-beta.2', 'dev note'),
  'packages/dev/src/cli.ts': 'export {};\n',
  'docs/notes/index.md': 'internal\n',
  'CLAUDE.md': 'internal\n',
  '.claude/agents/x.md': 'internal\n',
};
const VIBE: Record<string, string> = {
  'packages/vibe/package.json': pkg('maestrokit-vibe', '0.0.0'),
  'packages/vibe/README.md': '# maestrokit-vibe\n',
  'packages/vibe/src/cli.ts': 'export {};\n',
  'packages/vibe/shared-content.json': '[]\n',
  'packages/vibe/.gitignore-note.md': 'tracked\n',
};

describe.skipIf(!hasRootFile(SCRIPT) || process.platform === 'win32')('sync-public with the vibe package', () => {
  let tmp = '';
  afterEach(async () => {
    if (tmp !== '') await removeDir(tmp);
    tmp = '';
  });
  async function repos(): Promise<{ src: string; pub: string; mod: SyncModule }> {
    tmp = await makeTempDir('mk-sync-vibe-');
    const src = path.join(tmp, 'private');
    const pub = path.join(tmp, 'public');
    await mkdir(src, { recursive: true });
    await mkdir(pub, { recursive: true });
    await git(src, ['init', '-q', '-b', 'main']);
    await git(pub, ['init', '-q', '-b', 'main']);
    for (const [rel, text] of Object.entries(BASE)) await write(src, rel, text);
    await commitAll(src, 'chore(release): 0.1.0-beta.2', D(1));
    for (const rel of Object.keys(BASE).filter((r) => !/^(docs|\.claude)\/|^CLAUDE\.md$/.test(r))) await write(pub, rel, BASE[rel] ?? '');
    await commitAll(pub, 'feat: first public release', D(1));
    return { src, pub, mod: await syncModule() };
  }

  it('AC3: packages/vibe/ is in the allowlist; docs/, .claude/ and CLAUDE.md still are not', async () => {
    const { PUBLIC_PATHS } = await syncModule();
    expect(PUBLIC_PATHS).toContain('packages/vibe/');
    expect(PUBLIC_PATHS.filter((p) => p.startsWith('docs/') || p.startsWith('.claude/') || p === 'CLAUDE.md')).toEqual([]);
  });

  it('AC3: the commit that adds packages/vibe exports it (tracked files only); nothing internal goes', async () => {
    const { src, pub, mod } = await repos();
    for (const [rel, text] of Object.entries(VIBE)) await write(src, rel, text);
    await write(src, 'packages/vibe/tech/build-copy.md', 'ignored build copy\n');
    await write(src, '.gitignore', '/packages/vibe/tech/\n');
    await commitAll(src, 'feat: add the vibe package', D(2));
    mod.sync({ src, pub, log: () => undefined });
    const files = await tree(pub, 'HEAD');
    for (const rel of Object.keys(VIBE)) expect(files, rel).toContain(rel);
    expect(files).not.toContain('packages/vibe/tech/build-copy.md');
    expect(files.filter((f) => f.startsWith('docs/') || f.startsWith('.claude/') || f === 'CLAUDE.md')).toEqual([]);
  });

  it('AC3: a commit made before the vibe package is exported as before: same files, no vibe', async () => {
    const { src, pub, mod } = await repos();
    await write(src, 'packages/dev/src/cli.ts', 'export const v = 1;\n');
    await commitAll(src, 'fix: dev only', D(2));
    const expected = (await tree(src, 'HEAD')).filter((f) => !/^(docs|\.claude)\/|^CLAUDE\.md$/.test(f));
    for (const [rel, text] of Object.entries(VIBE)) await write(src, rel, text);
    await commitAll(src, 'feat: add the vibe package', D(3));
    mod.sync({ src, pub, log: () => undefined });
    expect(await tree(pub, 'HEAD~1')).toEqual(expected);
    expect((await tree(pub, 'HEAD')).filter((f) => f.startsWith('packages/vibe/')).length).toBeGreaterThan(0);
  });

  it('AC4: a release commit that bumps only packages/dev tags v<version> and nothing else', async () => {
    const { src, pub, mod } = await repos();
    for (const [rel, text] of Object.entries(VIBE)) await write(src, rel, text);
    await commitAll(src, 'feat: add the vibe package', D(2));
    await write(src, 'packages/dev/package.json', pkg('maestrokit', '0.1.0-beta.3'));
    await write(src, 'packages/dev/CHANGELOG.md', changelog('maestrokit', '0.1.0-beta.3', 'dev three'));
    await commitAll(src, 'chore(release): 0.1.0-beta.3', D(3));
    const tags = mod.sync({ src, pub, log: () => undefined });
    expect(tags.map((t) => t.tag)).toEqual(['v0.1.0-beta.3']);
    expect(tags[0]?.notes).toContain('dev three');
  });

  it('AC4: a release commit that bumps only packages/vibe tags maestrokit-vibe@<version> with the notes of its own CHANGELOG', async () => {
    const { src, pub, mod } = await repos();
    for (const [rel, text] of Object.entries(VIBE)) await write(src, rel, text);
    await commitAll(src, 'feat: add the vibe package', D(2));
    await write(src, 'packages/vibe/package.json', pkg('maestrokit-vibe', '0.1.0-beta.0'));
    await write(src, 'packages/vibe/CHANGELOG.md', changelog('maestrokit-vibe', '0.1.0-beta.0', 'vibe first'));
    await commitAll(src, 'chore(release): maestrokit-vibe 0.1.0-beta.0', D(3));
    const tags = mod.sync({ src, pub, log: () => undefined });
    expect(tags.map((t) => t.tag)).toEqual(['maestrokit-vibe@0.1.0-beta.0']);
    expect(tags[0]?.notes).toContain('vibe first');
    expect(tags[0]?.notes).not.toContain('dev note');
    expect((await git(pub, ['tag', '--list'])).split('\n')).toContain('maestrokit-vibe@0.1.0-beta.0');
  });

  it('AC4: a release commit that bumps both gets both tags', async () => {
    const { src, pub, mod } = await repos();
    for (const [rel, text] of Object.entries(VIBE)) await write(src, rel, text);
    await commitAll(src, 'feat: add the vibe package', D(2));
    await write(src, 'packages/dev/package.json', pkg('maestrokit', '0.1.0-beta.3'));
    await write(src, 'packages/dev/CHANGELOG.md', changelog('maestrokit', '0.1.0-beta.3', 'dev three'));
    await write(src, 'packages/vibe/package.json', pkg('maestrokit-vibe', '0.1.0-beta.0'));
    await write(src, 'packages/vibe/CHANGELOG.md', changelog('maestrokit-vibe', '0.1.0-beta.0', 'vibe first'));
    await commitAll(src, 'chore(release): both', D(3));
    const tags = mod.sync({ src, pub, log: () => undefined });
    expect(tags.map((t) => t.tag).sort()).toEqual(['maestrokit-vibe@0.1.0-beta.0', 'v0.1.0-beta.3']);
  });

  it('AC4: a chore(release) commit that changes no package version tags nothing', async () => {
    const { src, pub, mod } = await repos();
    for (const [rel, text] of Object.entries(VIBE)) await write(src, rel, text);
    await commitAll(src, 'feat: add the vibe package', D(2));
    await write(src, 'packages/vibe/README.md', '# maestrokit-vibe\n\nedited\n');
    await commitAll(src, 'chore(release): readme only', D(3));
    expect(mod.sync({ src, pub, log: () => undefined })).toEqual([]);
  });

  it('AC4: `--dry-run` prints the planned tags and creates none', async () => {
    const { src, pub } = await repos();
    for (const [rel, text] of Object.entries(VIBE)) await write(src, rel, text);
    await commitAll(src, 'feat: add the vibe package', D(2));
    await write(src, 'packages/vibe/package.json', pkg('maestrokit-vibe', '0.1.0-beta.0'));
    await write(src, 'packages/vibe/CHANGELOG.md', changelog('maestrokit-vibe', '0.1.0-beta.0', 'vibe first'));
    await commitAll(src, 'chore(release): maestrokit-vibe 0.1.0-beta.0', D(3));
    const r = await execa(process.execPath, [repoPath(SCRIPT), pub, '--dry-run'], { cwd: src, reject: false });
    expect(r.exitCode, String(r.stderr)).toBe(0);
    expect(String(r.stdout)).toContain('maestrokit-vibe@0.1.0-beta.0');
    expect((await git(pub, ['tag', '--list'])).trim()).toBe('');
  });

  it('AC4: the GitHub Release is titled `maestrokit-vibe <v>` with --prerelease and the vibe notes; maestrokit keeps `maestrokit <v>`', async () => {
    const { src, pub } = await repos();
    const remote = path.join(tmp, 'remote.git');
    await git(tmp, ['init', '-q', '--bare', '-b', 'main', remote]);
    await git(pub, ['remote', 'add', 'origin', remote]);
    await git(pub, ['push', '-q', 'origin', 'main']);
    for (const [rel, text] of Object.entries(VIBE)) await write(src, rel, text);
    await commitAll(src, 'feat: add the vibe package', D(2));
    await write(src, 'packages/dev/package.json', pkg('maestrokit', '0.1.0-beta.3'));
    await write(src, 'packages/dev/CHANGELOG.md', changelog('maestrokit', '0.1.0-beta.3', 'dev three'));
    await write(src, 'packages/vibe/package.json', pkg('maestrokit-vibe', '0.1.0-beta.0'));
    await write(src, 'packages/vibe/CHANGELOG.md', changelog('maestrokit-vibe', '0.1.0-beta.0', 'vibe first'));
    await commitAll(src, 'chore(release): both', D(3));
    const bin = path.join(tmp, 'bin');
    const calls = path.join(tmp, 'gh-calls.txt');
    await write(tmp, 'bin/gh', `#!/bin/sh\nif [ "$2" = view ]; then exit 1; fi\necho "$*" >> "${calls}"\nwhile [ $# -gt 0 ]; do if [ "$1" = --notes-file ]; then cat "$2" >> "${calls}"; fi; shift; done\n`);
    await chmod(path.join(bin, 'gh'), 0o755);
    const r = await execa(process.execPath, [repoPath(SCRIPT), pub], {
      cwd: src,
      reject: false,
      env: { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`, PUBLIC_REPO: 'owner/name' },
    });
    expect(r.exitCode, String(r.stderr)).toBe(0);
    const log = await readFile(calls, 'utf8');
    expect(log).toMatch(/release create maestrokit-vibe@0\.1\.0-beta\.0 .*--title maestrokit-vibe 0\.1\.0-beta\.0 .*--prerelease/);
    expect(log).toMatch(/release create v0\.1\.0-beta\.3 .*--title maestrokit 0\.1\.0-beta\.3 .*--prerelease/);
    expect(log).toContain('vibe first');
    expect(log).toContain('dev three');
  });
});
