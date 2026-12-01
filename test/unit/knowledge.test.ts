import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitBlobSha } from '../../src/core/hash.js';
import { parseSources } from '../../src/core/knowledge.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

/** `git hash-object <file>` — runs outside any repo (no git init), as BR4 requires the CLI to. */
async function gitHashObject(cwd: string, file: string): Promise<string> {
  const r = await execa('git', ['-c', 'core.autocrlf=false', 'hash-object', '--no-filters', file], { cwd });
  return r.stdout.trim();
}

describe('gitBlobSha (BR4, plan P3)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await makeTempDir();
  });
  afterEach(async () => {
    await removeDir(dir);
  });

  it.each([
    ['text', 'export const a = 1;\n'],
    ['empty', ''],
    ['CRLF', 'a\r\nb\r\n'],
    ['no trailing newline', 'x'],
    ['unicode', 'café ✔\n'],
  ])('AC5: %s file → same sha as git hash-object', async (_label, content) => {
    const file = path.join(dir, 'f.txt');
    await writeFile(file, content);
    const sha = await gitBlobSha(file);
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(sha).toBe(await gitHashObject(dir, file));
  });

  it('AC5: binary bytes → same sha as git hash-object', async () => {
    const file = path.join(dir, 'b.bin');
    await writeFile(file, Buffer.from([0, 255, 10, 13, 0, 1, 2]));
    expect(await gitBlobSha(file)).toBe(await gitHashObject(dir, file));
  });

  it('AC5: known value — "hello\\n" is ce013625030ba8dba906f756967f9e9ca394464a', async () => {
    const file = path.join(dir, 'h.txt');
    await writeFile(file, 'hello\n');
    expect(await gitBlobSha(file)).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });
});

describe('parseSources (BR4)', () => {
  const note = [
    '# core',
    '',
    '## Files',
    '| File | Role |',
    '|---|---|',
    '| `src/not-a-source.ts` | abcdef1234 |',
    '',
    '## Sources',
    'written_at_commit: 23f32e1',
    '| File | sha |',
    '|---|---|',
    '| `src/cli.ts` | ee16ade4ba98 |',
    '| `src/core/hash.ts` | 5651d6f686e2aa00bb11cc22dd33ee44ff556677 |',
    '',
    '## Gotchas',
    '| `src/after.ts` | 1234567 |',
    '',
  ].join('\n');

  it('AC5: reads the rows of the ## Sources table only, in order', () => {
    expect(parseSources(note)).toEqual([
      { file: 'src/cli.ts', sha: 'ee16ade4ba98' },
      { file: 'src/core/hash.ts', sha: '5651d6f686e2aa00bb11cc22dd33ee44ff556677' },
    ]);
  });

  it('AC5: CRLF note → same rows', () => {
    expect(parseSources(note.replace(/\n/g, '\r\n'))).toEqual(parseSources(note));
  });

  it('AC5: no ## Sources section → []', () => {
    expect(parseSources('# core\n\n## Files\n| `src/a.ts` | 1234567 |\n')).toEqual([]);
  });

  it('AC5: Sources as the last section (no heading after it) is read to the end', () => {
    expect(parseSources('# m\n## Sources\n| File | sha |\n|---|---|\n| `a/b.ts` | 1234567 |')).toEqual([{ file: 'a/b.ts', sha: '1234567' }]);
  });
});
