import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Writes `text` to a temp file next to `target`, then renames it over `target`; a crash never leaves half a file (spec mvp-cleanup BR5). */
export async function writeFileAtomic(target: string, text: string): Promise<void> {
  const temp = `${target}.${String(process.pid)}.tmp`;
  try {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(temp, text);
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}
