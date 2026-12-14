import { readFile } from 'node:fs/promises';
import { workingMinutes } from '../flow-tools/status-log.js';
import { symbols, type Io } from '../lib/output.js';
import { statusFileOf } from './log.js';

/** `<name> minutes [--spec <dir>] [--json]`: read-only; prints the working minutes and the number of breaks; no open part or no `Started:` → exit 1. */
export async function minutesCommand(o: { cwd: string; io: Io; json: boolean; spec?: string }): Promise<number> {
  const found = await statusFileOf(o.cwd, o.spec);
  if ('error' in found) {
    o.io.stderr.write(`${symbols.error} ${found.error}\n`);
    return 1;
  }
  const result = workingMinutes(await readFile(found.file, 'utf8'));
  if (result === null) {
    o.io.stderr.write(`${symbols.error} status.md has no readable "Started: <ISO 8601>" line — cannot count the minutes\n`);
    return 1;
  }
  o.io.stdout.write(o.json ? `${JSON.stringify(result)}\n` : `minutes: ${String(result.minutes)} · interrupted: ${String(result.interrupted)}\n`);
  return 0;
}
