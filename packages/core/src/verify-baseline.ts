import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from './atomic-write.js';
import { MaestroError } from './errors.js';
import { BaselineSchema, type Baseline, type BaselineStep } from './schemas/verify-baseline.js';
import { failureKey, type Failure } from './verify-parse.js';
import type { VerifyReport, VerifyStepName } from './verify.js';

export type { Baseline, BaselineStep } from './schemas/verify-baseline.js';

/** Project-relative POSIX path of the baseline (G1 Q1). */
export const BASELINE_FILE = '.maestrokit/verify-baseline.json';
const warning = (name: string): string => `Baseline unreadable — ignored. Run ${name} verify --save-baseline.`;

const fullPath = (cwd: string): string => path.join(cwd, ...BASELINE_FILE.split('/'));

/** Missing file → nulls; unreadable or invalid → a warning and no baseline. */
export async function readBaseline(cwd: string, name: string): Promise<{ baseline: Baseline | null; warning: string | null }> {
  let text: string;
  try {
    text = await readFile(fullPath(cwd), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { baseline: null, warning: null };
    return { baseline: null, warning: warning(name) };
  }
  try {
    const parsed = BaselineSchema.safeParse(JSON.parse(text));
    return parsed.success ? { baseline: parsed.data, warning: null } : { baseline: null, warning: warning(name) };
  } catch {
    return { baseline: null, warning: warning(name) };
  }
}

/** Saves every failure of a report made without a baseline, and `commit` (HEAD on a clean tree, else null); temp file + rename. Returns the number of failures saved. */
export async function writeBaseline(cwd: string, report: VerifyReport, commit: string | null): Promise<number> {
  const steps: Partial<Record<VerifyStepName, BaselineStep>> = {};
  let count = 0;
  for (const s of report.steps) {
    const keys = s.failures.map((f) => failureKey(s.name, f));
    count += keys.length;
    steps[s.name] = { failed: s.status === 'fail', parsed: s.parsed, keys, exitCode: s.exitCode, unread: s.unread };
  }
  const baseline: Baseline = { version: 1, commit, steps };
  try {
    await writeFileAtomic(fullPath(cwd), `${JSON.stringify(baseline, null, 2)}\n`);
  } catch (error) {
    throw new MaestroError('WRITE_FAILED', `Could not write ${BASELINE_FILE}: ${(error as Error).message}`, { cause: error });
  }
  return count;
}

/** Number of failures a baseline holds (every key of every step). */
export function baselineCount(b: Baseline): number {
  return Object.values(b.steps).reduce((n, s) => n + (s?.keys.length ?? 0), 0);
}

/** Multiset diff: a key saved n times hides at most n current failures. */
export function newFailures(step: VerifyStepName, failures: Failure[], base: BaselineStep | undefined): { fresh: Failure[]; preExisting: number } {
  const left = new Map<string, number>();
  for (const k of base?.keys ?? []) left.set(k, (left.get(k) ?? 0) + 1);
  const fresh: Failure[] = [];
  let preExisting = 0;
  for (const f of failures) {
    const k = failureKey(step, f);
    const n = left.get(k) ?? 0;
    if (n > 0) {
      left.set(k, n - 1);
      preExisting++;
    } else {
      fresh.push(f);
    }
  }
  return { fresh, preExisting };
}
