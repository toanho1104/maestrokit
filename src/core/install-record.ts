import { readFile } from 'node:fs/promises';
import { MaestroError } from './errors.js';
import { abs, RECORD_PATH } from './install-set.js';
import { InstallRecordSchema, type InstallRecord } from './schemas/record.js';

/** `.maestrokit/install.json` of `dir`; missing or invalid → `NOT_INSTALLED` (spec update-uninstall BR1). */
export async function readInstallRecord(dir: string): Promise<InstallRecord> {
  const notInstalled = (cause?: unknown): MaestroError =>
    new MaestroError('NOT_INSTALLED', `maestrokit is not installed here (no ${RECORD_PATH})`, {
      hint: 'Run maestrokit init first.',
      ...(cause === undefined ? {} : { cause }),
    });
  let text: string;
  try {
    text = await readFile(abs(dir, RECORD_PATH), 'utf8');
  } catch (error) {
    throw notInstalled(error);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw notInstalled(error);
  }
  const parsed = InstallRecordSchema.safeParse(data);
  if (!parsed.success) throw notInstalled(parsed.error);
  return parsed.data;
}
