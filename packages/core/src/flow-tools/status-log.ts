/** Pure helpers for the clock tools: they write and read the `## Log`, `Started:` and `Resumed:` lines of a part's `status.md` (and `run.md`). */

const eolOf = (text: string): string => (text.includes('\r\n') ? '\r\n' : '\n');

/** Start offsets of every line of `text` (a line includes its end of line). */
function lineStarts(text: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n' && i + 1 < text.length) starts.push(i + 1);
  return starts;
}

const lineAt = (text: string, starts: readonly number[], i: number): string => text.slice(starts[i], starts[i + 1] ?? text.length);
const bare = (line: string): string => line.replace(/\r?\n$/, '');

/** Insert `insert` at `at`; a text with no end of line there gets one first, so the old bytes stay a prefix. */
function insertAt(text: string, at: number, insert: string, eol: string): string {
  const head = text.slice(0, at);
  const needsEol = head !== '' && !head.endsWith('\n');
  return `${head}${needsEol ? eol : ''}${insert}${text.slice(at)}`;
}

/** Appends `- <time> · <step> · <result>` as the last line under `## Log`; adds the heading once when it is missing. Every other byte stays. */
export function addLogLine(text: string, time: string, step: string, result: string): string {
  const eol = eolOf(text);
  const entry = `- ${time} · ${step} · ${result}`;
  const starts = lineStarts(text);
  const logAt = starts.findIndex((_, i) => /^## Log[ \t]*$/.test(bare(lineAt(text, starts, i))));
  if (logAt === -1) {
    const lead = text === '' || text.endsWith('\n') ? '' : eol;
    return `${text}${lead}${eol}## Log${eol}${entry}${eol}`;
  }
  let last = logAt;
  for (let i = logAt + 1; i < starts.length; i++) {
    const line = bare(lineAt(text, starts, i));
    if (/^#{1,2}[ \t]/.test(line)) break;
    if (line.trim() !== '') last = i;
  }
  const end = starts[last + 1] ?? text.length;
  return insertAt(text, end, `${entry}${end === text.length && !text.endsWith('\n') ? '' : eol}`, eol);
}

/** Puts `Resumed: <time>` on its own line directly after the last `Started:` / `Resumed:` line (after the first line when there is none). */
function insertResumed(text: string, time: string): string {
  const eol = eolOf(text);
  const starts = lineStarts(text);
  let anchor = 0;
  starts.forEach((_, i) => {
    if (/^(Started|Resumed):/.test(lineAt(text, starts, i))) anchor = i;
  });
  const end = starts[anchor + 1] ?? text.length;
  return insertAt(text, end, `Resumed: ${time}${eol}`, eol);
}

/** A resume in `status.md`: the `Resumed:` header line and the log line `resumed · after a break`. */
export function addResumed(text: string, time: string): string {
  return addLogLine(insertResumed(text, time), time, 'resumed', 'after a break');
}

/** A resume in a chain's `run.md`: the `Resumed:` line, and the `Paused:` line removed. */
export function addResumedToRun(text: string, time: string): string {
  const kept = text.split(/(?<=\n)/).filter((l) => !/^Paused:/.test(l)).join('');
  return insertResumed(kept, time);
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/;

/** Milliseconds of an ISO 8601 time, null when it is not one. */
function parseIso(s: string | undefined): number | null {
  if (s === undefined || !ISO.test(s)) return null;
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}

const MINUTE_MS = 60_000;

/**
 * Working time of a part: `Started:` to the last log line, minus for each `Resumed:` the gap between the last log line before it and that line.
 * `interrupted` is the number of `Resumed:` lines. null when there is no readable `Started:` line.
 */
export function workingMinutes(text: string): { minutes: number; interrupted: number } | null {
  const start = parseIso(/^Started:[ \t]*(\S+)/m.exec(text)?.[1]);
  if (start === null) return null;
  const resumed = [...text.matchAll(/^Resumed:[ \t]*(\S+)/gm)].map((m) => parseIso(m[1]));
  const logAt = text.search(/^## Log[ \t]*\r?$/m);
  const logTimes: number[] = [];
  if (logAt !== -1) {
    const afterHeading = text.slice(logAt).replace(/^## Log[^\n]*\n?/, '');
    const next = afterHeading.search(/^#{1,2}[ \t]/m);
    for (const m of (next === -1 ? afterHeading : afterHeading.slice(0, next)).matchAll(/^- (\S+) · /gm)) {
      const t = parseIso(m[1]);
      if (t !== null) logTimes.push(t);
    }
  }
  const end = Math.max(start, ...logTimes);
  let breaks = 0;
  for (const r of resumed) {
    if (r === null) continue;
    const before = Math.max(start, ...logTimes.filter((t) => t < r));
    breaks += Math.max(0, r - before);
  }
  return { minutes: Math.max(0, Math.round((end - start - breaks) / MINUTE_MS)), interrupted: resumed.length };
}
