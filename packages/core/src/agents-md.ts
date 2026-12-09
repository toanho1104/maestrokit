/** Codex reads project instructions from this file; maestrokit keeps one marked block in it. */
export const AGENTS_MD = 'AGENTS.md';
export const AGENTS_OPEN = '<!-- >>> maestrokit -->';
export const AGENTS_CLOSE = '<!-- <<< maestrokit -->';

const blockOf = (body: string): string => `${AGENTS_OPEN}\n${body.endsWith('\n') ? body : `${body}\n`}${AGENTS_CLOSE}\n`;

/** Start and end (after the close marker's line break) of the block, or null. */
function findBlock(text: string): { start: number; end: number } | null {
  const start = text.indexOf(AGENTS_OPEN);
  if (start < 0) return null;
  const close = text.indexOf(AGENTS_CLOSE, start);
  if (close < 0) return null;
  let end = close + AGENTS_CLOSE.length;
  if (text.startsWith('\r\n', end)) end += 2;
  else if (text.startsWith('\n', end)) end += 1;
  return { start, end };
}

/**
 * Replaces the block in place, or appends it after the user's text with one line break in between
 * (so `removeAgentsBlock` gives the original back byte for byte).
 */
export function upsertAgentsBlock(text: string, body: string): string {
  const block = blockOf(body);
  const found = findBlock(text);
  if (found !== null) return `${text.slice(0, found.start)}${block}${text.slice(found.end)}`;
  return text === '' ? block : `${text}\n${block}`;
}

/** Removes the block and the one line break `upsertAgentsBlock` put before it. */
export function removeAgentsBlock(text: string): string {
  const found = findBlock(text);
  if (found === null) return text;
  let before = text.slice(0, found.start);
  if (before.endsWith('\r\n')) before = before.slice(0, -2);
  else if (before.endsWith('\n')) before = before.slice(0, -1);
  return `${before}${text.slice(found.end)}`;
}
