import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { MaestroError } from '../errors.js';
import { readInstallRecord } from '../install-record.js';
import { lostDecisions, parseStatus, planHasHeader, type StatusInfo } from '../flow-tools/close-check.js';
import { indexedAppFiles } from '../code-map.js';
import { runStale } from '../knowledge.js';
import { symbols, type Io } from '../lib/output.js';
import type { PackageInfo } from '../package.js';

const GIT_TIMEOUT_MS = 30_000;
const ROOT = '.maestrokit';
const EXCLUDE = `:(exclude)${ROOT}`;

async function readOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function git(cwd: string, args: readonly string[]): Promise<{ ok: boolean; stdout: string }> {
  const r = await execa('git', [...args], { cwd, reject: false, timeout: GIT_TIMEOUT_MS });
  return { ok: !r.failed && r.exitCode === 0, stdout: String(r.stdout) };
}

const lines = (s: string): string[] => s.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');

/** Part folders of `.maestrokit/specs/` whose status.md has an open C5 row (not done, stopped or skipped). */
export async function openParts(cwd: string): Promise<string[]> {
  const specs = path.join(cwd, ROOT, 'specs');
  let entries: string[];
  try {
    entries = (await readdir(specs, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  } catch {
    return [];
  }
  const open: string[] = [];
  for (const name of entries) {
    const text = await readOrNull(path.join(specs, name, 'status.md'));
    if (text !== null && parseStatus(text).openC5) open.push(name);
  }
  return open;
}

/** Newest mtime under `.maestrokit/notes/` (0 when none). */
async function newestNotes(dir: string): Promise<number> {
  let newest = 0;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    newest = Math.max(newest, e.isDirectory() ? await newestNotes(p) : (await stat(p)).mtimeMs);
  }
  return newest;
}

/** When the part started: the `Started:` line, else the birth time of status.md; null when neither exists. Never mtime. */
async function startedAt(file: string, started: string | null): Promise<number | null> {
  const parsed = started === null ? Number.NaN : Date.parse(started);
  if (!Number.isNaN(parsed)) return parsed;
  const birth = (await stat(file)).birthtimeMs;
  return birth > 0 ? birth : null;
}

/** Files changed since `base` (committed, uncommitted, untracked), outside `.maestrokit/`, relative to cwd. */
async function changedSince(cwd: string, base: string): Promise<Set<string> | null> {
  const valid = await git(cwd, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
  if (!valid.ok) return null;
  const diff = await git(cwd, ['diff', '--name-only', '--relative', base, '--', '.', EXCLUDE]);
  const others = await git(cwd, ['ls-files', '--others', '--exclude-standard', '--', '.', EXCLUDE]);
  if (!diff.ok || !others.ok) return null;
  return new Set([...lines(diff.stdout), ...lines(others.stdout)]);
}

async function checkProblems(o: { cwd: string; name: string; part: string; status: StatusInfo }): Promise<string[]> {
  const { cwd, status } = o;
  const problems: string[] = [];
  const changed = status.base === null ? null : await changedSince(cwd, status.base);
  if (changed === null) {
    return [`git: cannot compare with Base ${status.base ?? '(no Base: line in status.md)'} — fix the Base: line of ${ROOT}/specs/${o.part}/status.md`];
  }

  const stale = await runStale({ cwd, name: o.name, readOnly: true });
  const seen = new Set<string>();
  for (const m of stale.modules) {
    const entries = [
      ...m.changed.map((f) => ['CHANGED', f] as const),
      ...m.missing.map((f) => ['MISSING', f] as const),
      ...m.new.map((f) => ['NEW', f] as const),
      ...m.depChanged.map((f) => ['DEP-CHANGED', f] as const),
    ];
    for (const [kind, file] of entries) {
      if (!changed.has(file) || seen.has(`${kind} ${file}`)) continue;
      seen.add(`${kind} ${file}`);
      problems.push(`knowledge: ${kind} ${file} — update the knowledge note`);
    }
  }

  if (status.knowledgeNone === null) {
    const listed = new Set(stale.listed);
    const indexed = await indexedAppFiles(cwd);
    for (const file of [...changed].sort()) {
      if (indexed.has(file) && !listed.has(file)) problems.push(`knowledge: NO-NOTE ${file} — add it to a module note`);
    }
  }

  if (changed.size > 0 && status.notesNone === null) {
    const unreadable = status.started !== null && Number.isNaN(Date.parse(status.started));
    const since = unreadable ? null : await startedAt(path.join(cwd, ROOT, 'specs', o.part, 'status.md'), status.started);
    if (unreadable) {
      problems.push(`notes: the Started: line of status.md is not a date (${status.started}) — write an ISO 8601 time, e.g. 2026-12-09T08:00:00Z`);
    } else if (since === null) {
      problems.push('notes: status.md has no Started: line');
    } else if ((await newestNotes(path.join(cwd, ROOT, 'notes'))) <= since) {
      problems.push(`notes: source files changed but no file under ${ROOT}/notes/ changed since the part started (Started: line of status.md) — update the notes or add "Notes: none — <reason>" to status.md`);
    }
  }

  const planText = await readOrNull(path.join(cwd, ROOT, 'plan.md'));
  if (planText === null) {
    problems.push(`plan: ${ROOT}/plan.md is missing — create it with the table header row (| ID | Item |)`);
  } else if (!planHasHeader(planText)) {
    problems.push(`plan: ${ROOT}/plan.md lost its table header row (| ID | Item |)`);
  }
  const lost = lostDecisions(status.decisionsAtStart, await readOrNull(path.join(cwd, ROOT, 'decisions.md')));
  if (lost.length > 0) problems.push(`decisions: ${ROOT}/decisions.md lost rows present at the start: ${lost.join(', ')}`);
  return problems;
}

/** `<name> close-check [--part <folder>]`: read-only; problems → exit 1, no or several open parts → exit 2. */
export async function closeCheckCommand(o: { cwd: string; io: Io; pkg: PackageInfo; part?: string }): Promise<number> {
  const name = o.pkg.edition.name;
  await readInstallRecord(o.cwd, name);
  if (!(await git(o.cwd, ['rev-parse', '--is-inside-work-tree'])).ok) {
    throw new MaestroError('NOT_A_GIT_REPO', `${name} needs a git repository — run \`git init\` first`);
  }
  const open = await openParts(o.cwd);
  let part: string;
  if (o.part !== undefined) {
    const text = await readOrNull(path.join(o.cwd, ROOT, 'specs', o.part, 'status.md'));
    if (text === null) {
      o.io.stderr.write(`${symbols.error} no part "${o.part}" (no ${ROOT}/specs/${o.part}/status.md) — open parts: ${open.join(', ') || 'none'}\n`);
      return 2;
    }
    part = o.part;
  } else if (open.length === 1 && open[0] !== undefined) {
    part = open[0];
  } else {
    const detail = open.length === 0 ? 'no open part (no status.md under specs/ with a C5 row that is not done, stopped or skipped)' : `several open parts: ${open.join(', ')} — pick one with --part <folder>`;
    o.io.stderr.write(`${symbols.error} ${detail}\n`);
    return 2;
  }
  const text = (await readOrNull(path.join(o.cwd, ROOT, 'specs', part, 'status.md'))) ?? '';
  const status = parseStatus(text);
  const problems = await checkProblems({ cwd: o.cwd, name, part, status });
  if (problems.length === 0) {
    o.io.stdout.write(`close-check: ok${status.knowledgeNone === null ? '' : ` (Knowledge: none — ${status.knowledgeNone})`}\n`);
    return 0;
  }
  o.io.stdout.write(`${problems.map((p) => `close-check: ${p}`).join('\n')}\n`);
  return 1;
}
