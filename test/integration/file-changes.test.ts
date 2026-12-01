import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileChanges } from '../../src/core/file-changes.js';
import { exists, makeTempDir, removeDir, snapshotTree, writeText } from '../helpers/temp.js';

// Spec 2026-12-01-update-uninstall plan P2: every write / delete keeps the original in a backup folder;
// commit drops the backup, rollback restores the originals and removes what was created (BR9, AC10).
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
interface Setup { project: string; source: string }
async function setup(files: Record<string, string> = {}): Promise<Setup> {
  const root = await makeTempDir('mk-changes-');
  cleanup.push(root);
  const project = path.join(root, 'project');
  const source = path.join(root, 'source.md');
  await writeText(source, 'new content\n');
  for (const [rel, text] of Object.entries(files)) await writeText(path.join(project, ...rel.split('/')), text);
  await writeText(path.join(project, 'keep.txt'), 'keep\n');
  return { project, source };
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const backups = async (dir: string): Promise<string[]> => (await readdir(dir)).filter((n) => n.startsWith('.maestrokit-backup'));

describe('FileChanges (P2)', () => {
  it('AC10: write of a new file in new folders, then commit → file present, no backup folder', async () => {
    const s = await setup();
    const c = new FileChanges(s.project);
    await c.write('.claude/skills/a/SKILL.md', s.source);
    await c.commit();
    expect(await readFile(abs(s.project, '.claude/skills/a/SKILL.md'), 'utf8')).toBe('new content\n');
    expect(await backups(s.project)).toEqual([]);
  });

  it('AC10: write of a new file in new folders, then rollback → file and the folders it created are gone', async () => {
    const s = await setup();
    const before = await snapshotTree(s.project, {});
    const c = new FileChanges(s.project);
    await c.write('.claude/skills/a/SKILL.md', s.source);
    expect(await c.rollback()).toEqual([]);
    expect(await exists(abs(s.project, '.claude'))).toBe(false);
    expect(await snapshotTree(s.project, {})).toEqual(before);
  });

  it('AC10: overwrite, then rollback → the original bytes are back', async () => {
    const s = await setup({ '.claude/commands/mk-a.md': 'old\n' });
    const c = new FileChanges(s.project);
    await c.write('.claude/commands/mk-a.md', s.source);
    expect(await readFile(abs(s.project, '.claude/commands/mk-a.md'), 'utf8')).toBe('new content\n');
    expect(await c.rollback()).toEqual([]);
    expect(await readFile(abs(s.project, '.claude/commands/mk-a.md'), 'utf8')).toBe('old\n');
    expect(await backups(s.project)).toEqual([]);
  });

  it('AC10: remove, then rollback → the file is back; remove, then commit → gone, no backup', async () => {
    const s = await setup({ 'a/b.md': 'b\n' });
    const c1 = new FileChanges(s.project);
    await c1.remove('a/b.md');
    expect(await exists(abs(s.project, 'a/b.md'))).toBe(false);
    await c1.rollback();
    expect(await readFile(abs(s.project, 'a/b.md'), 'utf8')).toBe('b\n');
    const c2 = new FileChanges(s.project);
    await c2.remove('a/b.md');
    await c2.commit();
    expect(await exists(abs(s.project, 'a/b.md'))).toBe(false);
    expect(await backups(s.project)).toEqual([]);
  });

  it('AC10: removeDir, then rollback → the whole folder with every file is back', async () => {
    const s = await setup({ '.maestrokit/knowledge/index.md': 'i\n', '.maestrokit/specs/x/r.md': 'r\n', '.maestrokit/install.json': '{}\n' });
    const before = await snapshotTree(s.project, {});
    const c = new FileChanges(s.project);
    await c.removeDir('.maestrokit');
    expect(await exists(abs(s.project, '.maestrokit'))).toBe(false);
    expect(await c.rollback()).toEqual([]);
    expect(await snapshotTree(s.project, {})).toEqual(before);
  });

  it('AC10: several changes, then rollback → the project equals the state before', async () => {
    const s = await setup({ 'x/one.md': '1\n', 'x/two.md': '2\n', 'y/three.md': '3\n' });
    const before = await snapshotTree(s.project, {});
    const c = new FileChanges(s.project);
    await c.write('x/one.md', s.source);
    await c.remove('x/two.md');
    await c.removeDir('y');
    await c.write('z/new.md', s.source);
    expect(await c.rollback()).toEqual([]);
    expect(await snapshotTree(s.project, {})).toEqual(before);
  });
});
