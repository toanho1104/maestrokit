export const EXCLUDE_BEGIN = '# >>> maestrokit (managed by maestrokit init; do not edit)';
export const EXCLUDE_END = '# <<< maestrokit';

const isBegin = (line: string): boolean => line.startsWith('# >>> maestrokit');
const isEnd = (line: string): boolean => line.startsWith('# <<< maestrokit');

/**
 * Returns `text` with exactly one maestrokit block holding `entries` (BR8, plan P5). Lines
 * outside the block are kept as they are; an existing block is replaced in place.
 */
export function upsertExcludeBlock(text: string, entries: readonly string[]): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const block = [EXCLUDE_BEGIN, ...entries, EXCLUDE_END];
  const lines = text === '' ? [] : text.split(/\r?\n/);
  if (lines.length > 0 && lines.at(-1) === '') lines.pop();

  const start = lines.findIndex(isBegin);
  const end = start < 0 ? -1 : lines.findIndex((line, i) => i > start && isEnd(line));
  const out = start >= 0 && end >= 0
    ? [...lines.slice(0, start), ...block, ...lines.slice(end + 1)]
    : [...lines, ...block];
  return `${out.join(eol)}${eol}`;
}

/** Escapes the gitignore specials `\\`, `*`, `?`, `[` and a space that ends a path segment (BR1). */
export function escapeGitPattern(path: string): string {
  return path.replace(/[\\*?[]/g, (c) => `\\${c}`).replace(/ (?=\/|$)/g, '\\ ');
}

/** `text` without the maestrokit block and the blank line right after it; no block → unchanged (spec update-uninstall P4). */
export function removeExcludeBlock(text: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text === '' ? [] : text.split(/\r?\n/);
  const start = lines.findIndex(isBegin);
  const end = start < 0 ? -1 : lines.findIndex((line, i) => i > start && isEnd(line));
  if (start < 0 || end < 0) return text;
  const after = lines[end + 1] === '' && end + 1 < lines.length - 1 ? end + 2 : end + 1;
  const out = [...lines.slice(0, start), ...lines.slice(after)];
  if (out.length > 0 && out.at(-1) === '') out.pop();
  return out.length === 0 ? '' : `${out.join(eol)}${eol}`;
}
