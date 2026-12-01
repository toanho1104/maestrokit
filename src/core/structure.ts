import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { DEFAULT_KNOWLEDGE_DIR } from './knowledge-dir.js';

interface Rule {
  readonly segments: string[];
  /** true: a folder entry, covers its subfolders · false: the folder of a file entry, that folder only (F1) */
  readonly deep: boolean;
}

/** Backtick paths of the Folder column (2nd cell) of `structure.md` (plan P4). */
export function structureRules(markdown: string): Rule[] {
  const rules: Rule[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cell = line.split('|')[2] ?? '';
    for (const m of cell.matchAll(/`([^`]+)`/g)) {
      const value = (m[1] ?? '').trim();
      if (!value.includes('/') || value.includes(' ')) continue;
      // folders only (gate ① Q2): a file entry such as `src/features/<feature>/store.ts` stands for its folder
      const deep = value.endsWith('/');
      const dir = deep ? value.replace(/\/$/, '') : value.slice(0, value.lastIndexOf('/'));
      if (dir !== '') rules.push({ segments: dir.split('/'), deep });
    }
  }
  return rules;
}

/** One path segment; `<x>` stands for any non-empty text inside the segment (`<command>.ts`). */
function seg(pattern: string, part: string): boolean {
  if (!pattern.includes('<')) return pattern === part;
  const re = pattern.split(/<[^>]+>/).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+');
  return new RegExp(`^${re}$`).test(part);
}

function fits(file: string, rules: readonly Rule[]): boolean {
  const dirParts = file.split('/').slice(0, -1);
  return rules.some((r) => {
    if (r.deep ? r.segments.length > dirParts.length : r.segments.length !== dirParts.length) return false;
    return r.segments.every((p, i) => seg(p, dirParts[i] ?? ''));
  });
}

const isTest = (file: string): boolean => /(^|\/)__tests__\//.test(file) || /\.test\.[^/]+$/.test(file);

async function newFiles(cwd: string): Promise<string[]> {
  const untracked = await execa('git', ['ls-files', '--others', '--exclude-standard'], { cwd, reject: false });
  const added = await execa('git', ['diff', '--cached', '--name-only', '--diff-filter=A', '--relative'], { cwd, reject: false });
  const lines = (r: { exitCode?: number; stdout: unknown }): string[] =>
    r.exitCode === 0 ? String(r.stdout).split(/\r?\n/).filter(Boolean) : [];
  return [...new Set([...lines(untracked), ...lines(added)])].sort();
}

/** Checks new (or given) files against the Folder column of structure.md (BR6). */
export async function checkStructure(o: { cwd: string; knowledgeDir?: string; files?: string[] }): Promise<{ found: boolean; checked: string[]; misses: string[] }> {
  let markdown: string;
  try {
    markdown = await readFile(path.resolve(o.cwd, o.knowledgeDir ?? DEFAULT_KNOWLEDGE_DIR, 'structure.md'), 'utf8');
  } catch {
    return { found: false, checked: [], misses: [] };
  }
  const rules = structureRules(markdown);
  const candidates = o.files ?? (await newFiles(o.cwd));
  const checked = candidates
    .map((f) => f.split(path.sep).join('/').replace(/^\.\//, ''))
    .filter((f) => f.includes('/') && !isTest(f) && !f.startsWith('.'));
  return { found: true, checked, misses: checked.filter((f) => !fits(f, rules)) };
}
