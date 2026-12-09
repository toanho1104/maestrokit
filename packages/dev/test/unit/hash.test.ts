import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sha256File } from '@maestrokit/core/hash.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

/** install.json may write the digest with or without a `sha256:` prefix; the hex part is the contract. */
const hexOf = (digest: string): string => digest.replace(/^sha256:/, '');

describe('sha256File (BR5)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await makeTempDir();
  });
  afterEach(async () => {
    await removeDir(dir);
  });

  it('AC6: returns the sha256 of the file bytes as lower-case hex', async () => {
    const file = path.join(dir, 'a.md');
    await writeFile(file, 'hello\n');
    const digest = await sha256File(file);
    expect(hexOf(digest)).toBe(createHash('sha256').update('hello\n').digest('hex'));
    expect(hexOf(digest)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('AC6: hashes bytes as they are (CRLF and LF differ)', async () => {
    await writeFile(path.join(dir, 'lf.md'), 'a\n');
    await writeFile(path.join(dir, 'crlf.md'), 'a\r\n');
    expect(await sha256File(path.join(dir, 'lf.md'))).not.toBe(await sha256File(path.join(dir, 'crlf.md')));
  });

  it('AC6: an empty file has the empty-input digest', async () => {
    await writeFile(path.join(dir, 'empty'), '');
    expect(hexOf(await sha256File(path.join(dir, 'empty')))).toBe(createHash('sha256').update('').digest('hex'));
  });

  it('rejects for a missing file', async () => {
    await expect(sha256File(path.join(dir, 'missing'))).rejects.toThrow();
  });
});
