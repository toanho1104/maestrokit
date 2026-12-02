import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { parse } from 'yaml';
import { detectPackageManager } from './package-manager.js';
import { MaestroError } from './errors.js';
import { readProject } from './project.js';
import { newFailures, readBaseline } from './verify-baseline.js';
import { parseOutput, type Failure } from './verify-parse.js';

export type VerifyStepName = 'typecheck' | 'lint' | 'test';

export interface VerifyStep {
  readonly name: VerifyStepName;
  readonly command: string | null;
  /** `pass` also when every failure was in the baseline; `no-tests` when the runner found no tests */
  readonly status: 'pass' | 'fail' | 'skipped' | 'no-tests';
  readonly exitCode: number | null;
  readonly tail: string[];
  /** parsed failures not in the baseline (all of them without one) */
  readonly failures: Failure[];
  /** failures hidden by the baseline; an unparsed pre-existing failure counts 1 */
  readonly preExisting: number;
  /** false when the step failed and its output matched no known format */
  readonly parsed: boolean;
  /** error lines of a failed step that no parser rule read (normalized); `[]` otherwise */
  readonly unread: string[];
  /** why a skipped step was not run, e.g. `covered by lint` */
  readonly note?: string;
}

export interface VerifyReport {
  readonly steps: VerifyStep[];
  readonly ok: boolean;
  /** Ctrl-C stopped the run; the remaining steps were not run (F3) */
  readonly interrupted: boolean;
  /** a baseline file was read and used */
  readonly baseline: boolean;
  /** set when the baseline file exists but cannot be used */
  readonly warning: string | null;
}

const STEPS: readonly VerifyStepName[] = ['typecheck', 'lint', 'test'];
/** stack.yaml `commands` key used as the fallback of each step. */
const FALLBACK: Readonly<Record<VerifyStepName, string>> = { typecheck: 'typecheck', lint: 'lint', test: 'test_all' };
const TAIL_LINES = 15;

async function stackCommands(cwd: string): Promise<Record<string, unknown>> {
  try {
    const data: unknown = parse(await readFile(path.join(cwd, '.maestrokit', 'stack.yaml'), 'utf8'));
    const commands = (data as { commands?: unknown } | null)?.commands;
    return typeof commands === 'object' && commands !== null ? (commands as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const ESLINT_COMMAND = /\b(eslint|expo\s+lint)\b/;
const ESLINT_CONFIGS = [
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  'eslint.config.mts',
  'eslint.config.cts',
  '.eslintrc',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.json',
  '.eslintrc.yaml',
  '.eslintrc.yml',
];

/** The lint step runs ESLint: the command itself, or the `lint` script it calls. */
function runsEslint(command: string, script: unknown): boolean {
  return ESLINT_COMMAND.test(command) || (typeof script === 'string' && ESLINT_COMMAND.test(script));
}

async function hasEslintConfig(cwd: string, manifest: unknown): Promise<boolean> {
  if (typeof manifest === 'object' && manifest !== null && 'eslintConfig' in manifest) return true;
  for (const name of ESLINT_CONFIGS) {
    try {
      await access(path.join(cwd, name));
      return true;
    } catch {
      // next
    }
  }
  return false;
}

function tailOf(output: string): string[] {
  return output
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .slice(-TAIL_LINES);
}

/** Runs typecheck, lint and test of the project in `cwd`, each to the end; compares failures with the baseline unless `useBaseline` is false. */
export async function runVerify(o: { cwd: string; signal: AbortSignal; useBaseline?: boolean }): Promise<VerifyReport> {
  let project;
  try {
    project = await readProject(o.cwd);
  } catch (error) {
    if (error instanceof MaestroError && error.code === 'INVALID_MANIFEST') {
      throw new MaestroError('INVALID_MANIFEST', error.message, { hint: 'Fix package.json, then run maestrokit verify again.', cause: error });
    }
    throw error;
  }
  const scripts = (project.manifest as { scripts?: Record<string, unknown> } | null)?.scripts ?? {};
  const manager = await detectPackageManager(o.cwd);
  const fallbacks = await stackCommands(o.cwd);
  const { baseline, warning } = o.useBaseline === false ? { baseline: null, warning: null } : await readBaseline(o.cwd);
  const steps: VerifyStep[] = [];

  for (const name of STEPS) {
    if (o.signal.aborted) break;
    let command: string | null = null;
    if (typeof scripts[name] === 'string') {
      command = `${manager} run ${name}`;
    } else {
      const fb = fallbacks[FALLBACK[name]];
      if (typeof fb === 'string' && !fb.includes('{files}')) command = fb;
    }
    // `expo lint` / ESLint without a config would set ESLint up (install packages) — never run it
    if (command !== null && name === 'lint' && runsEslint(command, scripts.lint) && !(await hasEslintConfig(o.cwd, project.manifest))) {
      steps.push({ name, command: null, status: 'skipped', exitCode: null, tail: [], failures: [], preExisting: 0, parsed: true, unread: [], note: 'no ESLint config' });
      continue;
    }
    const coveredBy = fallbacks[`${name}_covered_by`];
    if (command === null && typeof coveredBy === 'string') {
      const note = `covered by ${coveredBy}`;
      steps.push({ name, command: null, status: 'skipped', exitCode: null, tail: [], failures: [], preExisting: 0, parsed: true, unread: [], note });
      continue;
    }
    if (command === null) {
      steps.push({ name, command: null, status: 'skipped', exitCode: null, tail: [], failures: [], preExisting: 0, parsed: true, unread: [] });
      continue;
    }
    const result = await execa(command, {
      cwd: o.cwd,
      shell: true,
      all: true,
      reject: false,
      cancelSignal: o.signal,
      env: { CI: 'true' },
    });
    if (o.signal.aborted) break;
    const exitCode = result.exitCode ?? 1;
    const base = { name, command, exitCode, unread: [] as string[] };
    if (exitCode === 0 && !result.failed) {
      steps.push({ ...base, status: 'pass', tail: [], failures: [], preExisting: 0, parsed: true });
      continue;
    }
    const output = String(result.all ?? '');
    const tail = tailOf(output);
    const parsedOutput = parseOutput(output, o.cwd);
    const before = baseline?.steps[name];
    const unread = parsedOutput.unread;
    const failed = { ...base, unread };
    // an error line no rule read and the baseline did not have → something new went wrong; older baselines have no `unread`
    const newUnread = before?.unread !== undefined && unread.some((l) => !before.unread?.includes(l));
    if (parsedOutput.failures.length > 0) {
      const { fresh, preExisting } = newFailures(name, parsedOutput.failures, before);
      // all failures known but a different exit code → something unparsed changed
      const exitChanged = typeof before?.exitCode === 'number' && before.exitCode !== exitCode;
      const fail = fresh.length > 0 || exitChanged || newUnread;
      steps.push({ ...failed, status: fail ? 'fail' : 'pass', tail, failures: fresh, preExisting, parsed: true });
    } else if (parsedOutput.noTests) {
      steps.push({ ...base, status: 'no-tests', tail: [], failures: [], preExisting: 0, parsed: true });
    } else if (before?.failed === true && !before.parsed) {
      steps.push({ ...failed, status: newUnread ? 'fail' : 'pass', tail, failures: [], preExisting: 1, parsed: false });
    } else {
      steps.push({ ...failed, status: 'fail', tail, failures: [], preExisting: 0, parsed: false });
    }
  }
  const interrupted = o.signal.aborted;
  return { steps, ok: !interrupted && steps.every((s) => s.status !== 'fail'), interrupted, baseline: baseline !== null, warning };
}
