import { access, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parse } from 'yaml';
import { createDartReader } from './dart-reader.js';
import { createRegexReader } from './regex-reader.js';
import { createTypescriptReader, type TypescriptApi } from './typescript-reader.js';

export interface ExportFact {
  readonly name: string;
  readonly kind: 'value' | 'type' | 'default' | 'reexport';
  /** the specifier of `export … from` */
  readonly from?: string;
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

/** A language reader (plan P1): new languages add a reader, nothing else changes. */
export interface CodeReader {
  readonly id: string;
  readonly extensions: readonly string[];
  read(file: string, text: string): FileFacts;
  /** globs used when the stack profile names none (spec dart-reader P3) */
  readonly defaultGlobs?: readonly string[];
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

/** Dart project: stack.yaml `language: dart`; without a stack.yaml, a pubspec.yaml and no package.json (spec dart-reader BR1). */
async function isDartProject(projectDir: string): Promise<boolean> {
  let stackText: string | null = null;
  try {
    stackText = await readFile(path.join(projectDir, '.maestrokit', 'stack.yaml'), 'utf8');
  } catch {
    // no stack profile
  }
  if (stackText !== null) {
    try {
      return (parse(stackText) as { language?: unknown } | null)?.language === 'dart';
    } catch {
      return false;
    }
  }
  return (await present(path.join(projectDir, 'pubspec.yaml'))) && !(await present(path.join(projectDir, 'package.json')));
}

/** Dart projects → the Dart reader; else the project's own `typescript` when it has one, else the regex reader (BR1). */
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
