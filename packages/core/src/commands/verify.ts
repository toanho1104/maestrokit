import type { PackageInfo } from '../package.js';
import { cleanHead } from '../git-state.js';
import { BASELINE_FILE, baselineCount, readBaseline, writeBaseline } from '../verify-baseline.js';
import { formatFailure } from '../verify-parse.js';
import { runVerify, type VerifyStep } from '../verify.js';
import type { Io } from '../lib/output.js';

/** Parsed failures shown per step before `… N more`. */
const MAX_FAILURES = 10;
/** A printed failure line, indent included. */
const LINE_MAX = 160;

function stepLines(s: VerifyStep): string[] {
  if (s.status === 'skipped') {
    if (s.note === undefined) return [`– ${s.name} skipped`];
    if (s.note.startsWith('covered by')) return [`– ${s.name} ${s.note}`];
    if (s.note.startsWith('no command')) return [`– ${s.name}: ${s.note}`];
    return [`– ${s.name} skipped (${s.note})`];
  }
  if (s.status === 'no-tests') return [`– ${s.name} no tests`];
  if (s.status === 'pass') return [s.preExisting > 0 ? `✔ ${s.name}: ${String(s.preExisting)} pre-existing (ignored)` : `✔ ${s.name}`];
  const head = `✖ ${s.name} (exit ${String(s.exitCode)})${s.preExisting > 0 ? `: ${String(s.preExisting)} pre-existing (ignored)` : ''}`;
  if (s.failures.length === 0) return [head, ...s.tail.map((l) => `  ${l}`)];
  const shown = s.failures.slice(0, MAX_FAILURES).map((f) => `  ${formatFailure(f, LINE_MAX - 2)}`);
  const more = s.failures.length - MAX_FAILURES;
  return [head, ...shown, ...(more > 0 ? [`  … ${String(more)} more`] : [])];
}

/**
 * `<name> verify [--save-baseline] [--json]`: exit 0 when no step has a new failure, 1 otherwise, 130 after Ctrl-C.
 * `--save-baseline` records the current failures and exits 0; it reuses the saved baseline, running nothing,
 * when it was saved on this commit with a clean tree and the tree is still clean.
 */
export async function verifyCommand(o: { cwd: string; io: Io; pkg: PackageInfo; signal: AbortSignal; json: boolean; saveBaseline?: boolean }): Promise<number> {
  const save = o.saveBaseline === true;
  const head = save ? await cleanHead(o.cwd) : null;
  if (save && head !== null) {
    const { baseline } = await readBaseline(o.cwd, o.pkg.edition.name);
    if (baseline?.commit === head) {
      const failures = baselineCount(baseline);
      o.io.stdout.write(o.json ? `${JSON.stringify({ reused: true, failures })}\n` : `Baseline reused: ${String(failures)} failures (same commit, no changes)\n`);
      return 0;
    }
  }
  const report = await runVerify({ cwd: o.cwd, name: o.pkg.edition.name, signal: o.signal, useBaseline: !save });
  if (report.warning !== null) o.io.stderr.write(`! ${report.warning}\n`);
  if (report.interrupted) {
    if (o.json) o.io.stdout.write(`${JSON.stringify(report)}\n`);
    return 130;
  }
  const saved = save ? await writeBaseline(o.cwd, report, head) : null;
  if (o.json) {
    o.io.stdout.write(`${JSON.stringify(report)}\n`);
  } else {
    const lines = report.steps.flatMap(stepLines);
    if (saved !== null) lines.push(`Baseline saved: ${String(saved)} failures (${BASELINE_FILE})`);
    o.io.stdout.write(`${lines.join('\n')}\n`);
  }
  if (save) return 0;
  return report.ok ? 0 : 1;
}
