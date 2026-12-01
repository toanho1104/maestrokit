import { statSync } from 'node:fs';
import path from 'node:path';

export interface ResolveContext {
  readonly projectDir: string;
  /** tsconfig `compilerOptions.paths` */
  readonly paths: Readonly<Record<string, readonly string[]>>;
  /** tsconfig `compilerOptions.baseUrl`, relative to the project */
  readonly baseUrl: string;
  /** pubspec `name` of a Dart project: `package:<name>/x` → `lib/x` (spec dart-reader BR5) */
  readonly dartPackage?: string | null;
}

const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];
const JS_TO_TS: Readonly<Record<string, readonly string[]>> = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };

/** Exact patterns first, then wildcards by longest prefix before `*`; ties keep tsconfig order (spec mvp-cleanup BR3). */
function orderedPaths(paths: Readonly<Record<string, readonly string[]>>): [string, readonly string[]][] {
  const rank = (pattern: string): number => (pattern.includes('*') ? pattern.indexOf('*') : Number.MAX_SAFE_INTEGER);
  return Object.entries(paths).sort(([a], [b]) => rank(b) - rank(a));
}

function isFile(abs: string): boolean {
  try {
    return statSync(abs).isFile();
  } catch {
    return false;
  }
}

/** A project-relative POSIX path → the file it means (exact, + extension, or `index.*`), or null. */
function probe(projectDir: string, rel: string): string | null {
  const norm = path.posix.normalize(rel);
  if (norm.startsWith('../') || norm === '..') return null;
  const abs = path.join(projectDir, ...norm.split('/'));
  if (isFile(abs)) return norm;
  for (const ext of EXTENSIONS) if (isFile(abs + ext)) return norm + ext;
  for (const ext of EXTENSIONS) if (isFile(path.join(abs, `index${ext}`))) return `${norm}/index${ext}`;
  // TypeScript ESM style: `./init.js` names `init.ts` or `init.tsx` (spec mvp-cleanup BR4)
  const ext = path.posix.extname(norm);
  for (const swap of JS_TO_TS[ext] ?? []) {
    const ts = norm.slice(0, -ext.length) + swap;
    if (isFile(path.join(projectDir, ...ts.split('/')))) return ts;
  }
  return null;
}

/** Dart URIs (BR5): `dart:` and other packages → null; own package → `lib/`; anything else is relative. */
function resolveDart(fromFile: string, uri: string, ctx: ResolveContext): string | null {
  if (uri.startsWith('dart:')) return null;
  if (uri.startsWith('package:')) {
    const name = ctx.dartPackage;
    const prefix = `package:${name ?? ''}/`;
    if (name == null || name === '' || !uri.startsWith(prefix)) return null;
    return exactFile(ctx.projectDir, `lib/${uri.slice(prefix.length)}`);
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(uri)) return null; // other schemes
  return exactFile(ctx.projectDir, path.posix.join(path.posix.dirname(fromFile), uri));
}

/** A project-relative path when that exact file exists inside the project, else null. */
function exactFile(projectDir: string, rel: string): string | null {
  const norm = path.posix.normalize(rel);
  if (norm.startsWith('../') || norm === '..' || path.posix.isAbsolute(norm)) return null;
  return isFile(path.join(projectDir, ...norm.split('/'))) ? norm : null;
}

/** Resolves an import specifier of `fromFile` (project-relative POSIX) to a project file, or null (BR3). */
export function resolveImport(fromFile: string, specifier: string, ctx: ResolveContext): string | null {
  if (fromFile.endsWith('.dart')) return resolveDart(fromFile, specifier, ctx);
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    return probe(ctx.projectDir, path.posix.join(path.posix.dirname(fromFile), specifier));
  }
  for (const [pattern, targets] of orderedPaths(ctx.paths)) {
    const star = pattern.indexOf('*');
    let rest: string | null = null;
    if (star < 0) {
      if (specifier === pattern) rest = '';
    } else {
      const head = pattern.slice(0, star);
      const tail = pattern.slice(star + 1);
      if (specifier.startsWith(head) && specifier.endsWith(tail) && specifier.length >= head.length + tail.length) {
        rest = specifier.slice(head.length, specifier.length - tail.length);
      }
    }
    if (rest === null) continue;
    for (const target of targets) {
      const mapped = target.includes('*') ? target.replace('*', rest) : target;
      const found = probe(ctx.projectDir, path.posix.join(ctx.baseUrl.split(path.sep).join('/'), mapped));
      if (found !== null) return found;
    }
  }
  return null;
}
