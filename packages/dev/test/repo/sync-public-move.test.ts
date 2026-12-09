import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { hasRootFile, repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

// scripts/sync-public.mjs replays one public commit per private commit. Commits made BEFORE the package moved to
// packages/dev hold the product at the repository root: they must still be exported with that layout, exactly as
// before the move (same files, same message). The first commit that has packages/dev/package.json switches the
// public tree to the new layout and removes the old root paths.
const SCRIPT = 'scripts/sync-public.mjs';
const PKG = 'packages/dev';

interface SyncModule {
  sync: (o: { src: string; pub: string; dryRun?: boolean; log?: (line: string) => void }) => { tag: string }[];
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
const show = (dir: string, rev: string, rel: string): Promise<string> => git(dir, ['show', `${rev}:${rel}`]);
const subjects = async (dir: string): Promise<string[]> => (await git(dir, ['log', '--reverse', '--format=%s'])).split('\n');

/** Product files of the old layout (package = repository root) and the internal files next to them. */
const OLD_PRODUCT: Record<string, string> = {
  'package.json': '{"name":"maestrokit","version":"1.0.0"}\n',
  'package-lock.json': '{"name":"maestrokit","lockfileVersion":3}\n',
  'README.md': '# maestrokit\n',
  'CHANGELOG.md': '# maestrokit\n\n## 1.0.0\n\n- first notes\n',
  'tsconfig.json': '{}\n',
  'commands/mk-feat.md': 'feat v1\n',
  'agents/tester/mk-tester.md': 'tester\n',
  'src/cli.ts': 'export {};\n',
  'test/cli.test.ts': 'export {};\n',
};
const INTERNAL: Record<string, string> = {
  'docs/notes/index.md': 'internal\n',
  'CLAUDE.md': 'internal\n',
  [SCRIPT]: '// internal\n',
};
/** What sat at the root in the old layout and belongs to the package in the new one. */
const MOVED = ['package.json', 'CHANGELOG.md', 'tsconfig.json', 'commands', 'agents', 'src', 'test'];
const D = (day: number): string => `2026-01-0${day}T00:00:00Z`;

/** The move itself, not committed: the package folders go to packages/dev, the root becomes the workspace. */
async function movePackage(src: string): Promise<void> {
  await mkdir(path.join(src, ...PKG.split('/')), { recursive: true });
  for (const name of MOVED) await rename(path.join(src, name), path.join(src, ...PKG.split('/'), name));
  await write(src, 'package.json', '{"name":"maestrokit-workspace","private":true,"workspaces":["packages/*"]}\n');
  await write(src, 'package-lock.json', '{"name":"maestrokit-workspace","lockfileVersion":3}\n');
  await write(src, `${PKG}/README.md`, '# maestrokit\n\nv2\n');
  await write(src, 'README.md', '# maestrokit workspace\n');
}

/**
 * Private history: old-layout commit (already public) → old-layout product commit (README + a command) →
 * old-layout commit touching only a product folder → the move → a new-layout product commit.
 * `pub` holds the first commit's product files, as the sync left them before the move.
 */
async function fixture(tmp: string): Promise<{ src: string; pub: string }> {
  const src = path.join(tmp, 'private');
  const pub = path.join(tmp, 'public');
  await mkdir(src, { recursive: true });
  await mkdir(pub, { recursive: true });
  await git(src, ['init', '-q', '-b', 'main']);
  await git(pub, ['init', '-q', '-b', 'main']);

  for (const [rel, text] of Object.entries({ ...OLD_PRODUCT, ...INTERNAL })) await write(src, rel, text);
  await commitAll(src, 'chore(release): 1.0.0', D(1));
  for (const [rel, text] of Object.entries(OLD_PRODUCT)) await write(pub, rel, text);
  await commitAll(pub, 'feat: first public release', D(1));

  await write(src, 'commands/mk-feat.md', 'feat v2\n');
  await write(src, 'README.md', '# maestrokit\n\nv2\n');
  await commitAll(src, 'feat: old layout, a command and the readme', D(2));

  await write(src, 'commands/mk-fix.md', 'fix v1\n');
  await commitAll(src, 'feat: old layout, only a command', D(3));

  await movePackage(src);
  await commitAll(src, 'refactor: move the package to packages/dev', D(4));

  await write(src, `${PKG}/commands/mk-feat.md`, 'feat v3\n');
  await commitAll(src, 'feat: new layout, a command', D(5));
  return { src, pub };
}

const OLD_TREE = Object.keys(OLD_PRODUCT).sort();
const NEW_TREE = [
  'README.md',
  'package-lock.json',
  'package.json',
  `${PKG}/CHANGELOG.md`,
  `${PKG}/README.md`,
  `${PKG}/agents/tester/mk-tester.md`,
  `${PKG}/commands/mk-feat.md`,
  `${PKG}/commands/mk-fix.md`,
  `${PKG}/package.json`,
  `${PKG}/src/cli.ts`,
  `${PKG}/test/cli.test.ts`,
  `${PKG}/tsconfig.json`,
].sort();

// Private-repo only; the script unpacks with `tar` (Linux CI and the developer's machine).
describe.skipIf(!hasRootFile(SCRIPT) || process.platform === 'win32')('sync-public across the move to packages/dev (F1)', () => {
  let tmp = '';
  afterEach(async () => {
    if (tmp !== '') await removeDir(tmp);
    tmp = '';
  });
  async function synced(): Promise<{ pub: string; log: string[] }> {
    tmp = await makeTempDir('mk-sync-move-');
    const { src, pub } = await fixture(tmp);
    const log: string[] = [];
    (await syncModule()).sync({ src, pub, log: (line) => log.push(line) });
    return { pub, log };
  }

  it('F1: every product commit gets one public commit with its own message, before and after the move', async () => {
    const { pub, log } = await synced();
    expect(await subjects(pub)).toEqual([
      'feat: first public release',
      'feat: old layout, a command and the readme',
      'feat: old layout, only a command',
      'refactor: move the package to packages/dev',
      'feat: new layout, a command',
    ]);
    expect(log.filter((l) => l.includes('internal only'))).toEqual([]);
  });

  it('F1: a commit made before the move is exported with the old root layout (product kept, nothing internal)', async () => {
    const { pub } = await synced();
    // HEAD~3 = "a command and the readme", HEAD~2 = "only a command"
    expect(await tree(pub, 'HEAD~3')).toEqual(OLD_TREE);
    expect(await show(pub, 'HEAD~3', 'commands/mk-feat.md')).toBe('feat v2');
    expect(await show(pub, 'HEAD~3', 'README.md')).toBe('# maestrokit\n\nv2');
    expect(await tree(pub, 'HEAD~2')).toEqual([...OLD_TREE, 'commands/mk-fix.md'].sort());
    expect(await show(pub, 'HEAD~2', 'commands/mk-fix.md')).toBe('fix v1');
  });

  it('F1: the move commit switches the public tree to packages/dev and removes the old root paths', async () => {
    const { pub } = await synced();
    expect(await tree(pub, 'HEAD~1')).toEqual(NEW_TREE);
    expect(await show(pub, 'HEAD~1', `${PKG}/commands/mk-feat.md`)).toBe('feat v2');
    expect(await show(pub, 'HEAD~1', 'package.json')).toContain('maestrokit-workspace');
  });

  it('F1: a commit after the move is exported with the new layout', async () => {
    const { pub } = await synced();
    expect(await tree(pub, 'HEAD')).toEqual(NEW_TREE);
    expect(await show(pub, 'HEAD', `${PKG}/commands/mk-feat.md`)).toBe('feat v3');
  });

  it('F1: a run that ends before the move keeps the old layout product in the public clone', async () => {
    tmp = await makeTempDir('mk-sync-move-');
    const { src, pub } = await fixture(tmp);
    await git(src, ['checkout', '-q', 'HEAD~2']); // the last commit before the move
    (await syncModule()).sync({ src, pub, log: () => undefined });
    expect(await subjects(pub)).toEqual(['feat: first public release', 'feat: old layout, a command and the readme', 'feat: old layout, only a command']);
    expect(await tree(pub, 'HEAD')).toEqual([...OLD_TREE, 'commands/mk-fix.md'].sort());
  });

  it('F1: one commit that moves the package and changes its content is exported once, with the new layout and the new content', async () => {
    tmp = await makeTempDir('mk-sync-move-');
    const { src, pub } = await fixture(tmp);
    await git(src, ['reset', '-q', '--hard', 'HEAD~2']); // back to the last commit before the move
    await movePackage(src);
    await write(src, `${PKG}/commands/mk-feat.md`, 'feat v4\n');
    await write(src, `${PKG}/commands/mk-new.md`, 'new v1\n');
    await commitAll(src, 'refactor: move and change in one commit', D(4));

    (await syncModule()).sync({ src, pub, log: () => undefined });

    expect((await subjects(pub)).at(-1)).toBe('refactor: move and change in one commit');
    expect(await subjects(pub)).toHaveLength(4);
    expect(await tree(pub, 'HEAD')).toEqual([...NEW_TREE, `${PKG}/commands/mk-new.md`].sort());
    expect(await show(pub, 'HEAD', `${PKG}/commands/mk-feat.md`)).toBe('feat v4');
    expect(await tree(pub, 'HEAD~1')).toEqual([...OLD_TREE, 'commands/mk-fix.md'].sort());
  });

  it('F1: a run that starts after the move copies new-layout commits and skips internal-only ones (old root names included)', async () => {
    tmp = await makeTempDir('mk-sync-move-');
    const { src, pub } = await fixture(tmp);
    const { sync } = await syncModule();
    sync({ src, pub, log: () => undefined });
    // Internal files only; `src/` and `test/` at the root are no longer product paths in the new layout.
    await write(src, 'docs/notes/index.md', 'internal, changed\n');
    await write(src, SCRIPT, '// internal, changed\n');
    await write(src, 'src/scratch.ts', 'export {};\n');
    await commitAll(src, 'docs: internal only', D(6));
    await write(src, `${PKG}/src/cli.ts`, 'export const v = 2;\n');
    await commitAll(src, 'fix: new layout, the cli', D(7));
    const log: string[] = [];

    sync({ src, pub, log: (line) => log.push(line) });

    expect((await subjects(pub)).slice(-2)).toEqual(['feat: new layout, a command', 'fix: new layout, the cli']);
    expect(log.filter((l) => l.includes('internal only'))).toHaveLength(1);
    expect(await tree(pub, 'HEAD')).toEqual(NEW_TREE);
    expect(await show(pub, 'HEAD', `${PKG}/src/cli.ts`)).toBe('export const v = 2;');
  });

  it('F1: before the move, a commit that touches only internal files is still skipped', async () => {
    tmp = await makeTempDir('mk-sync-move-');
    const { src, pub } = await fixture(tmp);
    await git(src, ['reset', '-q', '--hard', 'HEAD~2']);
    await write(src, 'docs/notes/index.md', 'internal, changed\n');
    await write(src, SCRIPT, '// internal, changed\n');
    await commitAll(src, 'docs: internal only', D(4));
    const log: string[] = [];

    (await syncModule()).sync({ src, pub, log: (line) => log.push(line) });

    expect(await subjects(pub)).toHaveLength(3);
    expect(log.filter((l) => l.includes('internal only'))).toHaveLength(1);
    expect(await tree(pub, 'HEAD')).toEqual([...OLD_TREE, 'commands/mk-fix.md'].sort());
  });
});
