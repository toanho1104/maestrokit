import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { addLogLine, addResumed, addResumedToRun } from '../flow-tools/status-log.js';
import { writeFileAtomic } from '../atomic-write.js';
import { symbols, type Io } from '../lib/output.js';
import { openParts } from './close-check.js';

const ROOT = '.maestrokit';

async function readOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

/** The `status.md` of the part named by `--spec` (a path, or a folder name under `.maestrokit/specs/`), or of the only open part. Else a plain message. */
export async function statusFileOf(cwd: string, spec: string | undefined): Promise<{ file: string } | { error: string }> {
  if (spec !== undefined) {
    const direct = path.join(path.resolve(cwd, spec.replace(/\\/g, path.sep)), 'status.md');
    const named = path.join(cwd, ROOT, 'specs', spec, 'status.md');
    for (const file of [direct, named]) if ((await readOrNull(file)) !== null) return { file };
    return { error: `no status.md in "${spec}"` };
  }
  const open = await openParts(cwd);
  if (open.length === 1 && open[0] !== undefined) return { file: path.join(cwd, ROOT, 'specs', open[0], 'status.md') };
  return { error: open.length === 0 ? 'no open part (no status.md under .maestrokit/specs/ with a C5 row that is not done, stopped or skipped) — name one with --spec <folder>' : `several open parts: ${open.join(', ')} — name one with --spec <folder>` };
}

/** ISO 8601 UTC time with seconds, from the clock at this call. */
/** One line of text: every newline and run of whitespace becomes one space, so an argument can never add a line or a heading. */
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

const now = (): string => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

/** `<name> log <step> <result…>` or `log --resumed`: appends a log line (and a resume) with the time of this call; no open part → exit 1. */
export async function logCommand(o: { cwd: string; io: Io; words: readonly string[]; resumed: boolean; spec?: string }): Promise<number> {
  const [step, ...rest] = o.words;
  if (!o.resumed && (step === undefined || step.trim() === '')) {
    o.io.stderr.write(`${symbols.error} give a step and a result — usage: log <step> <result…> | log --resumed\n`);
    return 2;
  }
  const found = await statusFileOf(o.cwd, o.spec);
  if ('error' in found) {
    o.io.stderr.write(`${symbols.error} ${found.error}\n`);
    return 1;
  }
  const text = await readFile(found.file, 'utf8');
  const time = now();
  if (!o.resumed) {
    await writeFileAtomic(found.file, addLogLine(text, time, oneLine(step ?? ''), oneLine(rest.join(' '))));
    o.io.stdout.write(`log: ${time} · ${step ?? ''}\n`);
    return 0;
  }
  await writeFileAtomic(found.file, addResumed(text, time));
  const runFile = path.join(o.cwd, ROOT, 'run.md');
  const run = await readOrNull(runFile);
  if (run !== null) await writeFileAtomic(runFile, addResumedToRun(run, time));
  o.io.stdout.write(`log: resumed ${time}\n`);
  return 0;
}
