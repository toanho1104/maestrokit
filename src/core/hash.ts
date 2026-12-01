import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

/** sha256 of the file bytes, lower-case hex (BR5). */
export async function sha256File(file: string): Promise<string> {
  return createHash('sha256').update(await readFile(file)).digest('hex');
}

/** Git blob sha of the file bytes (`sha1("blob <len>\0" + bytes)`), the same as `git hash-object`, no git needed. */
export async function gitBlobSha(file: string): Promise<string> {
  const bytes = await readFile(file);
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}
