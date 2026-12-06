import { access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createDartReader } from './dart-reader.js';
import { createRegexReader } from './regex-reader.js';
import { createTypescriptReader, type TypescriptApi } from './typescript-reader.js';

export interface ExportFact {
  readonly name: string;
  readonly kind: 'value' | 'type' | 'default' | 'reexport';
  /** the specifier of `export … from` */
  readonly from?: string;
  /** declaration head without its body or value, one line (`signatureText`); absent for re-exports and `export { x }` */
  readonly signature?: string;
}

export interface ImportFact {
  readonly specifier: string;
  /** names on the exporting side: `y` for `{ y as z }`, `default`, `*` */
  readonly names: string[];
  /** project-relative POSIX file, null for packages and unresolved (filled by the map) */
  readonly resolved: string | null;
}

export interface FileFacts {
  readonly exports: ExportFact[];
  readonly imports: ImportFact[];
}

/** A language reader: new languages add a reader, nothing else changes. */
export interface CodeReader {
  readonly id: string;
  readonly extensions: readonly string[];
  read(file: string, text: string): FileFacts;
  /** source globs of this language */
  readonly defaultGlobs?: readonly string[];
}

const SIGNATURE_MAX = 160;

/** One-line signature: no `export` / `default` / `declare`, whitespace collapsed, at most 160 chars (`…` when cut). */
export function signatureText(raw: string): string {
  const one = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:export|default|declare)\s+)+/, '');
  return one.length <= SIGNATURE_MAX ? one : `${one.slice(0, SIGNATURE_MAX - 1).trimEnd()}…`;
}

/** Where a JS/TS declaration head ends when read from `start` in source text. */
export type JsHeadMode = 'decl' | 'var' | 'type';

/**
 * The head of a JS/TS declaration in `text` from `start`: `decl` (function, class, interface, enum) ends at the body `{`
 * or `;`; `var` (one declarator, keyword included by the caller) ends at `=` — an arrow or function value is kept up to
 * `=>` / its body; `type` ends at `;` or a line that does not continue the type. Brackets `()`, `[]`, `<>` and
 * nested `{}` are skipped.
 */
export function jsHead(text: string, start: number, mode: JsHeadMode): string {
  let depth = 0;
  let angle = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    const prev = text[i - 1] ?? '';
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === '<') angle += 1;
    else if (ch === '>' && prev !== '=' && angle > 0) angle -= 1;
    if (depth > 0 || angle > 0) continue;
    if (ch === '{') {
      if (mode === 'decl') return text.slice(start, i);
      if (mode === 'type' || mode === 'var') {
        const end = matching(text, i);
        i = end;
        continue;
      }
    }
    if (ch === ';') return text.slice(start, i);
    if (mode === 'var' && (ch === ',' || ch === '\n')) {
      if (ch === ',' || text.slice(start, i).trim().endsWith('=') === false) return text.slice(start, i);
    }
    if (mode === 'type' && ch === '\n') {
      const before = text.slice(start, i).trimEnd();
      const next = /^\s*(\S)/.exec(text.slice(i + 1))?.[1] ?? '';
      if (!/[=|&,(<:]$/.test(before) && !'|&'.includes(next)) return text.slice(start, i);
    }
    if (mode === 'var' && ch === '=' && text[i + 1] !== '>' && text[i + 1] !== '=' && !'=!<>'.includes(prev)) {
      const head = text.slice(start, i);
      const value = text.slice(i + 1).replace(/^\s+/, '');
      const offset = text.length - value.length;
      if (/^(?:async\s+)?function\b/.test(value)) return `${head}= ${jsHead(text, offset, 'decl')}`;
      const arrow = arrowEnd(text, offset);
      return arrow === -1 ? head : `${head}= ${text.slice(offset, arrow + 2)}`;
    }
  }
  return text.slice(start);
}

/** Index of the `}` closing the `{` at `open` (end of text when unbalanced). */
function matching(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return text.length - 1;
}

/** Index of `=>` when the value at `start` is an arrow function (`(…) =>`, `x =>`, `async …`, `<T>(…) =>`), else -1. */
function arrowEnd(text: string, start: number): number {
  const m = /^(?:async\s+)?(?:<[^>]*>\s*)?(?:[A-Za-z_$][\w$]*|\()/.exec(text.slice(start));
  if (m === null) return -1;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '(' || ch === '[' || ch === '<' || ch === '{') depth += 1;
    else if ((ch === ')' || ch === ']' || ch === '}' || (ch === '>' && text[i - 1] !== '=')) && depth > 0) depth -= 1;
    else if (depth === 0 && ch === '=' && text[i + 1] === '>') return i;
    else if (depth === 0 && (ch === ';' || ch === '\n' || ch === ',')) return -1;
  }
  return -1;
}

export const JS_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.js', '.jsx'];

/** `node_modules/typescript` in `projectDir` or a parent folder — never a global install (NODE_PATH). */
async function findProjectTypescript(projectDir: string): Promise<string | null> {
  for (let dir = path.resolve(projectDir); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', 'typescript', 'package.json');
    try {
      await access(candidate);
      return candidate;
    } catch {
      // keep walking up
    }
    if (path.dirname(dir) === dir) return null;
  }
}

const present = (p: string): Promise<boolean> => access(p).then(() => true, () => false);

/** Dart project: a pubspec.yaml and no package.json. */
async function isDartProject(projectDir: string): Promise<boolean> {
  return (await present(path.join(projectDir, 'pubspec.yaml'))) && !(await present(path.join(projectDir, 'package.json')));
}

/** Dart projects → the Dart reader; else the project's own `typescript` when it has one, else the regex reader. */
export async function loadReader(projectDir: string): Promise<CodeReader> {
  if (await isDartProject(projectDir)) return createDartReader();
  const pkg = await findProjectTypescript(projectDir);
  if (pkg !== null) {
    try {
      const ts = createRequire(pkg)('typescript') as TypescriptApi;
      if (typeof ts.createSourceFile === 'function') return createTypescriptReader(ts);
    } catch {
      // unusable install → regex
    }
  }
  return createRegexReader();
}
