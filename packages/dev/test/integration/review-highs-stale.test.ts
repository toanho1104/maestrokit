import { rm } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { parseSources, runStale } from '@maestrokit/core/knowledge.js';
import { blobShaOf, byModule, DEFAULT_KNOWLEDGE, setupKnowledgeProject, type KnowledgeProject } from '../helpers/knowledge-project.js';
import { removeDir, writeText } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';
import path from 'node:path';

// AC3 (stale reads bare and backticked Sources rows) and AC4 (NEW lists only files the code map would index).
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(files: Record<string, string>): Promise<KnowledgeProject> {
  const p = await setupKnowledgeProject(files);
  cleanup.push(p.root);
  return p;
}
const SRC = { 'src/a.ts': 'export const a = 1;\n', 'src/b.ts': 'export const b = 2;\n' };

/** A module note whose Sources rows are written the way `cell` formats the file name. */
async function writeNote(p: KnowledgeProject, module: string, files: readonly string[], cell: (f: string) => string): Promise<void> {
  const rows: string[] = [];
  for (const f of files) rows.push(`| ${cell(f)} | ${(await blobShaOf(path.join(p.dir, ...f.split('/')))).slice(0, 12)} |`);
  const text = [`# ${module}`, '', '## Sources', 'written_at_commit: 0000000', '| File | sha |', '|---|---|', ...rows, ''].join('\n');
  await writeText(path.join(p.dir, ...DEFAULT_KNOWLEDGE.split('/'), 'modules', `${module}.md`), text);
}
const run = (p: KnowledgeProject) => runStale({ name: maestrokit.name, cwd: p.dir });

describe('AC3: stale parses bare and backticked Sources rows', () => {
  it('AC3: a note written bare, files unchanged → fresh', async () => {
    const p = await project(SRC);
    await writeNote(p, 'core', ['src/a.ts', 'src/b.ts'], (f) => f);
    const r = await run(p);
    expect(r.fresh).toBe(true);
    expect(byModule(r.modules, 'core')).toMatchObject({ changed: [], missing: [], new: [] });
  });

  it('AC3: a note written bare, then its file changed → CHANGED', async () => {
    const p = await project(SRC);
    await writeNote(p, 'core', ['src/a.ts', 'src/b.ts'], (f) => f);
    await p.write('src/a.ts', 'export const a = 99;\n');
    const r = await run(p);
    expect(r.fresh).toBe(false);
    expect(byModule(r.modules, 'core')?.changed).toEqual(['src/a.ts']);
  });

  it('AC3: a backticked note, then its file changed → CHANGED (as before)', async () => {
    const p = await project(SRC);
    await writeNote(p, 'core', ['src/a.ts', 'src/b.ts'], (f) => `\`${f}\``);
    await p.write('src/b.ts', 'export const b = 99;\n');
    expect(byModule((await run(p)).modules, 'core')?.changed).toEqual(['src/b.ts']);
  });

  it('AC3: a bare row for a deleted file → MISSING', async () => {
    const p = await project(SRC);
    await p.write('src/gone.ts', 'x\n');
    await writeNote(p, 'core', ['src/a.ts', 'src/b.ts', 'src/gone.ts'], (f) => f);
    await rm(path.join(p.dir, 'src', 'gone.ts'));
    expect(byModule((await run(p)).modules, 'core')?.missing).toEqual(['src/gone.ts']);
  });

  it('AC3: a bare row counts as listed — its file is not NEW', async () => {
    const p = await project({ ...SRC, 'src/c.ts': 'export const c = 3;\n' });
    await writeNote(p, 'core', ['src/a.ts', 'src/b.ts'], (f) => f);
    await writeNote(p, 'extra', ['src/c.ts'], (f) => f);
    const r = await run(p);
    expect(r.fresh).toBe(true);
    for (const m of r.modules) expect(m.new).toEqual([]);
  });

  it('AC3: the header and separator rows are never parsed as sources', () => {
    const note = ['# m', '## Sources', 'written_at_commit: abc1234', '| File | sha |', '|---|---|', '| src/a.ts | 0123456789ab |', '| `src/b.ts` | 0123456789ab |', ''].join('\n');
    expect(parseSources(note).map((r) => r.file)).toEqual(['src/a.ts', 'src/b.ts']);
  });
});

describe('AC4: NEW lists only source files the code map would index', () => {
  it('AC4: test files and non-source files next to the listed ones are not NEW; a new source file still is', async () => {
    const p = await project({
      ...SRC,
      'src/a.test.ts': 'test\n',
      'src/b.spec.ts': 'spec\n',
      'src/README.md': '# readme\n',
      'src/logo.png': 'png\n',
      'src/data.json': '{}\n',
      'src/c.ts': 'export const c = 3;\n',
    });
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    const r = await run(p);
    expect(byModule(r.modules, 'core')?.new).toEqual(['src/c.ts']);
  });

  it('AC4: only test and non-source files unlisted → fresh', async () => {
    const p = await project({ ...SRC, 'src/a.test.ts': 'test\n', 'src/README.md': '# r\n', 'src/icon.png': 'png\n', 'src/config.json': '{}\n' });
    await p.note('core', ['src/a.ts', 'src/b.ts']);
    const r = await run(p);
    expect(r.fresh).toBe(true);
    expect(byModule(r.modules, 'core')?.new).toEqual([]);
  });

  it('AC4: a test folder file (`__tests__/`) next to the listed ones is not NEW', async () => {
    const p = await project({ ...SRC, 'src/__tests__/x.ts': 'x\n' });
    await p.note('core', ['src/a.ts', 'src/b.ts', 'src/__tests__/x.ts']);
    await p.write('src/__tests__/y.ts', 'y\n');
    const r = await run(p);
    expect(byModule(r.modules, 'core')?.new).toEqual([]);
  });
});
