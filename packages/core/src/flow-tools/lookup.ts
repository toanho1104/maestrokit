export type LookupSource = 'notes' | 'plan' | 'decisions' | 'knowledge';

export interface LookupFile {
  readonly source: LookupSource;
  /** project-relative POSIX path */
  readonly file: string;
  readonly text: string;
}

export interface LookupHit {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

export interface LookupSourceReport {
  readonly name: LookupSource;
  readonly total: number;
  readonly hits: LookupHit[];
}

export interface LookupReport {
  readonly where: string | null;
  readonly sources: LookupSourceReport[];
}

export const NOTES_INDEX = '.maestrokit/notes/index.md';
const SOURCE_ORDER: readonly LookupSource[] = ['notes', 'plan', 'decisions', 'knowledge'];
const MAX_HITS = 5;
const WIDTH = 220;
const MIN_LINE = 4;

/** Lowercased keywords of 2 or more characters. */
export function parseKeywords(args: readonly string[]): string[] {
  return args.map((w) => w.toLowerCase()).filter((w) => w.length > 1);
}

/** The `## Where we are` section of the notes index, up to the next `## ` heading; null when absent. */
export function whereWeAre(indexText: string): string | null {
  const lines = indexText.split(/\r?\n/);
  const range = whereRange(lines);
  return range === null ? null : lines.slice(range.start, range.end).join('\n').trim();
}

/** Line indexes [start, end) of the `## Where we are` section, or null. */
function whereRange(lines: readonly string[]): { start: number; end: number } | null {
  const start = lines.findIndex((l) => /^## Where we are/.test(l));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  return { start, end: end < 0 ? lines.length : end };
}

/** Ranks the lines of the files by the keywords; a rare word counts more than a common one. */
export function buildLookup(o: { words: readonly string[]; files: readonly LookupFile[] }): LookupReport {
  // the Where-we-are section is printed first on its own, so its lines are not hits again
  const lines = o.files.flatMap((f) => {
    const all = f.text.split(/\r?\n/);
    const skip = f.source === 'notes' && f.file === NOTES_INDEX ? whereRange(all) : null;
    return all
      .map((line, i) => ({ source: f.source, file: f.file, n: i + 1, line, low: line.toLowerCase() }))
      .filter((_, i) => skip === null || i < skip.start || i >= skip.end);
  });
  const weight = new Map(o.words.map((w) => [w, 1 / (1 + Math.log(1 + lines.filter((l) => l.low.includes(w)).length))]));
  const sources = SOURCE_ORDER.map((name): LookupSourceReport => {
    const hits = lines
      .filter((l) => l.source === name && l.line.trim().length >= MIN_LINE)
      .map((l) => ({ score: o.words.reduce((s, w) => s + (l.low.includes(w) ? (weight.get(w) ?? 0) : 0), 0), hit: { file: l.file, line: l.n, text: l.line.trim().slice(0, WIDTH) } }))
      .filter((h) => h.score > 0)
      .sort((x, y) => y.score - x.score);
    return { name, total: hits.length, hits: hits.slice(0, MAX_HITS).map((h) => h.hit) };
  });
  const index = o.files.find((f) => f.source === 'notes' && f.file === NOTES_INDEX);
  return { where: index === undefined ? null : whereWeAre(index.text), sources };
}
