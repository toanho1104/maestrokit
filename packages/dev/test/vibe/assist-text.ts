import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { VIBE_ROOT } from './helpers.js';

/**
 * The text of the assistant step: `SKILL.md` plus every file of its `references/`.
 * Tests that look for a rule sentence read this, so a sentence can move between the skill and a reference file
 * without the test losing its check. Size, front matter and "stays in the skill" checks read `SKILL.md` alone.
 */
export const ASSIST_DIR = path.join(VIBE_ROOT, 'shared', 'mk-assist');

const norm = (s: string): string => s.replace(/\r\n/g, '\n');
const readOr = (p: string): string => (existsSync(p) ? norm(readFileSync(p, 'utf8')) : '');

/** `SKILL.md` alone ('' when missing). */
export const assistSkill = (dir: string = ASSIST_DIR): string => readOr(path.join(dir, 'SKILL.md'));

/** `references/<name>` → text, sorted by name. */
export function assistRefs(dir: string = ASSIST_DIR): Record<string, string> {
  const refDir = path.join(dir, 'references');
  if (!existsSync(refDir)) return {};
  return Object.fromEntries(readdirSync(refDir).filter((n) => n.endsWith('.md')).sort().map((n) => [n, readOr(path.join(refDir, n))]));
}

/** The skill and all its reference files, joined with a newline. */
export const assistAll = (dir: string = ASSIST_DIR): string => [assistSkill(dir), ...Object.values(assistRefs(dir))].join('\n');

/**
 * Every section whose heading matches `heading` (written as `## Title`; any `#`..`###` level matches), taken from the skill
 * and all its reference files, joined. '' when no file has it.
 */
export function assistSection(heading: RegExp, dir: string = ASSIST_DIR): string {
  const parts: string[] = [];
  for (const t of [assistSkill(dir), ...Object.values(assistRefs(dir))]) {
    for (const p of t.split(/^(?=#{1,3} )/m)) {
      const first = (p.split('\n')[0] ?? '').replace(/^#{1,3} /, '## ');
      if (heading.test(first)) parts.push(p);
    }
  }
  return parts.join('\n');
}
