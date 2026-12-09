import { signatureText, type CodeReader, type ExportFact, type FileFacts, type ImportFact } from './reader.js';

/** Dart source globs. */
export const DART_GLOBS: readonly string[] = ['lib/**/*.dart', 'bin/**/*.dart', 'test/**/*.dart'];

const IDENT = '[A-Za-z_$][\\w$]*';
const KEYWORDS = new Set(['final', 'const', 'var', 'late', 'external', 'static', 'covariant', 'required', 'Function', 'get', 'set']);

type Frame = { kind: 'string'; quote: string; triple: boolean; raw: boolean } | { kind: 'interp'; depth: number };

const isIdentChar = (ch: string | undefined): boolean => ch !== undefined && /[\w$]/.test(ch);

/**
 * One pass over the source: `code` = comments blanked, strings kept (for directives);
 * `bare` = comments and everything inside strings blanked, newlines kept (for declarations).
 * Handles `'''`/`"""`, raw `r'…'`, `${…}` interpolation and nested block comments.
 */
export function blankDart(text: string): { code: string; bare: string } {
  let code = '';
  let bare = '';
  const stack: Frame[] = [];
  const blank = (s: string): string => s.replace(/[^\n]/g, ' ');
  const emit = (s: string, inString: boolean): void => {
    code += s;
    bare += inString ? blank(s) : s;
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    const top = stack.at(-1);
    if (top?.kind === 'string') {
      if (!top.raw && ch === '\\') {
        emit(text.slice(i, i + 2), true);
        i += 2;
        continue;
      }
      const close = top.triple ? top.quote.repeat(3) : top.quote;
      if (text.startsWith(close, i)) {
        stack.pop();
        emit(close, stack.length > 0);
        i += close.length;
        continue;
      }
      if (!top.raw && text.startsWith('${', i)) {
        stack.push({ kind: 'interp', depth: 1 });
        emit('${', true);
        i += 2;
        continue;
      }
      if (!top.triple && ch === '\n') {
        stack.pop(); // unterminated single-line string: recover at the line end
        emit(ch, stack.length > 0);
        i += 1;
        continue;
      }
      emit(ch, true);
      i += 1;
      continue;
    }
    // code or interpolation
    const inString = stack.length > 0;
    if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i);
      const stop = end === -1 ? text.length : end;
      code += blank(text.slice(i, stop));
      bare += blank(text.slice(i, stop));
      i = stop;
      continue;
    }
    if (text.startsWith('/*', i)) {
      let depth = 0;
      let j = i;
      while (j < text.length) {
        if (text.startsWith('/*', j)) {
          depth += 1;
          j += 2;
        } else if (text.startsWith('*/', j)) {
          depth -= 1;
          j += 2;
          if (depth === 0) break;
        } else j += 1;
      }
      code += blank(text.slice(i, j));
      bare += blank(text.slice(i, j));
      i = j;
      continue;
    }
    const raw = ch === 'r' && (text[i + 1] === "'" || text[i + 1] === '"') && !isIdentChar(text[i - 1]);
    const q = raw ? text[i + 1]! : ch;
    if (q === "'" || q === '"') {
      if (raw) {
        emit('r', inString);
        i += 1;
      }
      const triple = text.startsWith(q.repeat(3), i);
      emit(triple ? q.repeat(3) : q, inString);
      i += triple ? 3 : 1;
      stack.push({ kind: 'string', quote: q, triple, raw });
      continue;
    }
    if (top?.kind === 'interp') {
      if (ch === '{') top.depth += 1;
      if (ch === '}') {
        top.depth -= 1;
        if (top.depth === 0) {
          stack.pop();
          emit(ch, true);
          i += 1;
          continue;
        }
      }
    }
    emit(ch, inString);
    i += 1;
  }
  return { code, bare };
}

function names(list: string | undefined): string[] {
  return (list ?? '')
    .split(',')
    .map((n) => n.trim())
    .filter((n) => new RegExp(`^${IDENT}$`).test(n));
}

/** `show A, B` lists of a directive's tail; empty when there is none. */
function shown(tail: string): string[] {
  const out: string[] = [];
  for (const m of tail.matchAll(/\bshow\s+([\w$\s,]+?)(?=\s+(?:show|hide)\b|\s*$)/g)) out.push(...names(m[1]));
  return out;
}

const DIRECTIVE = /^[ \t]*(import|export|part)\s+(?!of\b)(['"])([^'"\n]*)\2([^;]*);/gm;

function directives(code: string, bare: string): FileFacts {
  const exports: ExportFact[] = [];
  const imports: ImportFact[] = [];
  for (const m of code.matchAll(DIRECTIVE)) {
    // the keyword must be code, not text inside a ''' string (step 5 F3)
    const lead = m[0].indexOf(m[1]!) + m[1]!.length;
    if (bare.slice(m.index, m.index + lead) !== code.slice(m.index, m.index + lead)) continue;
    const [, keyword, , uri = '', rest = ''] = m;
    const tail = rest.replace(/\bif\s*\([^)]*\)\s*(['"])[^'"]*\1/g, ' '); // conditional URIs: main URI only (Q2)
    const show = shown(tail);
    if (keyword === 'export') {
      for (const name of show.length > 0 ? show : ['*']) exports.push({ name, kind: 'reexport', from: uri });
    }
    imports.push({ specifier: uri, names: keyword === 'part' || show.length === 0 ? ['*'] : show, resolved: null });
  }
  return { exports, imports };
}

const OPENERS = new Set(['(', '[']);
const CLOSERS = new Set([')', ']']);

/** Splits a head on top-level commas (outside (), [], {}, <>). */
function splitTop(head: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of head) {
    if ('([{<'.includes(ch)) depth += 1;
    else if (')]}>'.includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  parts.push(current);
  return parts;
}

/** Index of the first plain `=` (not `==`, `=>`, `<=`, `>=`, `!=`) outside brackets, or -1. */
function assignIndex(head: string): number {
  let depth = 0;
  for (let i = 0; i < head.length; i++) {
    const ch = head[i]!;
    if (OPENERS.has(ch) || ch === '{') depth += 1;
    else if (CLOSERS.has(ch) || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === '=' && depth === 0 && head[i + 1] !== '=' && head[i + 1] !== '>' && !'=<>!'.includes(head[i - 1] ?? '')) return i;
  }
  return -1;
}

/** Removes `@name`, `@a.b<T>(…)` annotations with balanced `<>` and `()` (step 5 F1). */
function stripAnnotations(head: string): string {
  let out = '';
  let i = 0;
  while (i < head.length) {
    const m = head[i] === '@' ? new RegExp(`^@${IDENT}(?:\\.${IDENT})*`).exec(head.slice(i)) : null;
    if (m === null) {
      out += head[i];
      i += 1;
      continue;
    }
    let j = i + m[0].length;
    for (const [open, close] of [['<', '>'], ['(', ')']] as const) {
      let k = j;
      while (head[k] === ' ' || head[k] === '\n' || head[k] === '\t') k += 1;
      if (head[k] !== open) continue;
      let depth = 0;
      for (; k < head.length; k++) {
        if (head[k] === open) depth += 1;
        else if (head[k] === close && --depth === 0) break;
      }
      j = k + 1;
    }
    out += ' ';
    i = j;
  }
  return out;
}

const lastIdent = (s: string): string | undefined => new RegExp(`(${IDENT})\\s*$`).exec(s)?.[1];

/** `head` up to its top-level `=>` (an expression body), or all of it. */
function beforeArrow(head: string): string {
  let depth = 0;
  for (let i = 0; i < head.length; i++) {
    const ch = head[i]!;
    if ('([{'.includes(ch)) depth += 1;
    else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === '=' && head[i + 1] === '>') return head.slice(0, i);
  }
  return head;
}

/** Names a top-level head declares, each with its signature (the head without body or value). */
function classify(rawHead: string): ExportFact[] {
  const head = stripAnnotations(rawHead)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^external\s+/, '');
  if (head === '' || /^(import|export|part|library)\b/.test(head)) return [];
  const sig = (text: string): string => signatureText(text);
  const type = (name: string | undefined): ExportFact[] => (name === undefined ? [] : [{ name, kind: 'type', signature: sig(head) }]);
  let m = new RegExp(`^(?:(?:abstract|sealed|base|final|interface|mixin)\\s+)*class\\s+(${IDENT})`).exec(head);
  if (m) return type(m[1]);
  m = new RegExp(`^(?:base\\s+)?mixin\\s+(${IDENT})`).exec(head);
  if (m) return type(m[1]);
  m = new RegExp(`^enum\\s+(${IDENT})`).exec(head);
  if (m) return type(m[1]);
  m = new RegExp(`^extension\\s+type\\s+(?:const\\s+)?(${IDENT})`).exec(head);
  if (m) return type(m[1]);
  if (/^extension\b/.test(head)) {
    m = new RegExp(`^extension\\s+(${IDENT})\\s*(?:<[^{]*?>)?\\s+on\\b`).exec(head);
    return m ? type(m[1]) : [];
  }
  if (/^typedef\b/.test(head)) {
    const eq = head.indexOf('=');
    if (eq >= 0) return type(new RegExp(`^typedef\\s+(${IDENT})`).exec(head)?.[1]);
    const paren = head.indexOf('(');
    return type(lastIdent((paren >= 0 ? head.slice(0, paren) : head).replace(/<[^<>]*>\s*$/, '')));
  }
  m = new RegExp(`(?:^|\\s)(?:get|set)\\s+(${IDENT})\\b`).exec(head);
  if (m && m[1] !== undefined && !KEYWORDS.has(m[1])) return [{ name: m[1], kind: 'value', signature: sig(beforeArrow(head)) }];
  const paren = head.indexOf('(');
  const eq = assignIndex(head);
  if (paren >= 0 && (eq < 0 || paren < eq)) {
    const name = lastIdent(head.slice(0, paren).replace(/<[^<>]*(?:<[^<>]*>[^<>]*)*>\s*$/, ''));
    if (name !== undefined && name !== 'Function') return [{ name, kind: 'value', signature: sig(beforeArrow(head)) }];
  }
  const out: ExportFact[] = [];
  for (const part of splitTop(head)) {
    const at = assignIndex(part);
    const decl = at >= 0 ? part.slice(0, at) : part;
    const name = lastIdent(decl);
    if (name !== undefined && !KEYWORDS.has(name)) out.push({ name, kind: 'value', signature: sig(decl) });
  }
  return out;
}

/** Top-level declarations of the blanked source: heads end at `;` or a body `{` outside brackets. */
function declarations(bare: string): ExportFact[] {
  const found: ExportFact[] = [];
  let head = '';
  let nest = 0; // (), [] and braces inside them
  let body = 0; // depth inside a top-level body
  for (const ch of bare) {
    if (body > 0) {
      if (ch === '{') body += 1;
      else if (ch === '}') body -= 1;
      continue;
    }
    if (nest > 0) {
      if (OPENERS.has(ch) || ch === '{') nest += 1;
      else if (CLOSERS.has(ch) || ch === '}') nest -= 1;
      head += ch;
      continue;
    }
    if (OPENERS.has(ch)) {
      nest += 1;
      head += ch;
    } else if (ch === '{') {
      found.push(...classify(head));
      head = '';
      body = 1;
    } else if (ch === ';') {
      found.push(...classify(head));
      head = '';
    } else if (ch === '}') {
      head = ''; // stray close: resync
    } else head += ch;
  }
  found.push(...classify(head));
  const seen = new Set<string>();
  return found.filter((e) => {
    if (e.name.startsWith('_') || seen.has(e.name)) return false;
    seen.add(e.name);
    return true;
  });
}

/** Dart reader without the Dart SDK: directives + public top-level names. */
export function createDartReader(): CodeReader {
  return {
    id: 'dart-regex',
    extensions: ['.dart'],
    defaultGlobs: DART_GLOBS,
    read(_file: string, text: string): FileFacts {
      const { code, bare } = blankDart(text.replace(/^\uFEFF/, '')); // BOM (step 5 F2)
      const facts = directives(code, bare);
      return { exports: [...facts.exports, ...declarations(bare)], imports: facts.imports };
    },
  };
}
