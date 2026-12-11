import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { noteText, blobShaOf } from '../helpers/knowledge-project.js';
import { removeDir } from '../helpers/temp.js';
import { HAS_VIBE } from './helpers.js';
import { flowProject, PART, type FlowProject } from './flow-tools-helpers.js';

// AC5: close-check NO-NOTE (a changed, code-map-indexed file no note lists) and the `Knowledge: none — <reason>` escape.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<FlowProject> {
  const p = await flowProject();
  cleanup.push(p.root, p.env.HOME ?? '');
  return p;
}
/** A notes file newer than the part's start, so the notes check is satisfied and only the knowledge lines matter. */
const notesDone = (p: FlowProject): Promise<void> => p.touch('.maestrokit/notes/topics/pasta.md', 120);
const lines = (out: string): string[] => out.split('\n').filter((l) => l.startsWith('close-check:'));
const noNote = (out: string): string[] => lines(out).filter((l) => /knowledge: NO-NOTE/.test(l));
/** status.md of the part plus one extra line (the status helper has no option for it). */
async function addLine(p: FlowProject, line: string): Promise<void> {
  const file = path.join(p.dir, '.maestrokit', 'specs', PART, 'status.md');
  await writeFile(file, `${(await readFile(file, 'utf8')).replace(/\n*$/, '\n')}${line}\n`);
}

describe.skipIf(!HAS_VIBE)('AC5: close-check NO-NOTE', () => {
  it('AC5: a changed source file in a folder no note covers → `knowledge: NO-NOTE <file>`, exit 1', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('lib/z.ts', 'export const z = 1;\n');
    await notesDone(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(noNote(r.stdout)).toHaveLength(1);
    expect(noNote(r.stdout)[0]).toContain('NO-NOTE lib/z.ts');
  });

  it('AC5: a changed source file next to listed ones (unlisted) is NO-NOTE too', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('src/new.ts', 'export const n = 1;\n');
    await notesDone(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(noNote(r.stdout).join('\n')).toContain('NO-NOTE src/new.ts');
  });

  it('AC5: changed test files, non-source files and `.maestrokit/` files are not NO-NOTE', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('lib/z.test.ts', 'test\n');
    await p.write('test/helper.ts', 'export const h = 1;\n');
    await p.write('docs/README.md', '# docs\n');
    await p.write('assets/logo.png', 'png\n');
    await p.write('config/app.json', '{}\n');
    await notesDone(p);
    const r = await p.run(['close-check']);
    expect(noNote(r.stdout)).toEqual([]);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC5: a file a note lists with a bare Sources row is listed: no NO-NOTE, no NEW, exit 0', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('src/new.ts', 'export const n = 1;\n');
    const rows = ['src/a.ts', 'src/b.ts', 'src/new.ts'];
    const sha = async (f: string): Promise<string> => (await blobShaOf(path.join(p.dir, ...f.split('/')))).slice(0, 12);
    const bare = noteText('core', []).replace(/\n$/, '') + '\n' + (await Promise.all(rows.map(async (f) => `| ${f} | ${await sha(f)} |`))).join('\n') + '\n';
    await p.write('.maestrokit/knowledge/modules/core.md', bare);
    await notesDone(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC5: files already listed keep today\'s behaviour — a listed file that changed is still `CHANGED`', async () => {
    const p = await project();
    await p.status(PART);
    await p.write('src/a.ts', 'export const a = 2;\n');
    await notesDone(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(lines(r.stdout).some((l) => /knowledge.*CHANGED src\/a\.ts/.test(l))).toBe(true);
    expect(noNote(r.stdout)).toEqual([]);
  });
});

describe.skipIf(!HAS_VIBE)('AC5: the `Knowledge: none — <reason>` escape', () => {
  it('AC5: the escape turns NO-NOTE off and the reason is echoed in the ok line, exit 0', async () => {
    const p = await project();
    await p.status(PART);
    await addLine(p, 'Knowledge: none — config-only change');
    await p.write('lib/z.ts', 'export const z = 1;\n');
    await notesDone(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(noNote(r.stdout)).toEqual([]);
    expect(r.stdout).toContain('close-check: ok');
    expect(r.stdout).toContain('config-only change');
  });

  it('AC5: the escape does not hide a CHANGED line of a listed file', async () => {
    const p = await project();
    await p.status(PART);
    await addLine(p, 'Knowledge: none — config-only change');
    await p.write('src/a.ts', 'export const a = 2;\n');
    await p.write('lib/z.ts', 'export const z = 1;\n');
    await notesDone(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(lines(r.stdout).some((l) => /knowledge.*CHANGED src\/a\.ts/.test(l))).toBe(true);
    expect(noNote(r.stdout)).toEqual([]);
  });

  it('AC5: the escape does not replace the notes check (`Notes: none —` does)', async () => {
    const p = await project();
    await p.status(PART);
    await addLine(p, 'Knowledge: none — config-only change');
    await p.write('lib/z.ts', 'export const z = 1;\n');
    await p.touch('.maestrokit/notes/index.md', -3600);
    await p.touch('.maestrokit/notes/topics/pasta.md', -3600);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(lines(r.stdout).some((l) => /close-check: notes/.test(l))).toBe(true);
  });
});
