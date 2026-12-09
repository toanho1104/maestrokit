import { JS_EXTENSIONS, jsHead, signatureText, type CodeReader, type ExportFact, type FileFacts, type ImportFact } from './reader.js';

/**
 * Removes comments while keeping strings (a `//` inside quotes is not a comment). The inside of a template literal is
 * blanked, newlines kept, so text in it never looks like an import or export.
 */
function stripComments(text: string): string {
  return text.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m, str: string | undefined) => {
    if (str === undefined) return ' ';
    return str.startsWith('`') ? `\`${str.slice(1, -1).replace(/[^\n]/g, ' ')}\`` : str;
  });
}

const OPEN = new Set(['(', '[', '{']);
const CLOSE = new Set([')', ']', '}']);

/**
 * Names declared by `export const|let|var` starting at `start`: the statement runs to `;` at depth 0, or to a depth-0
 * newline that does not follow `,` or `=`; declarators split on depth-0 commas.
 */
function declaredNames(text: string, start: number): { name: string; text: string }[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (quote !== null) {
      current += ch;
      if (ch === '\\') current += text[++i] ?? '';
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (OPEN.has(ch)) depth++;
    else if (CLOSE.has(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === ';') break;
    else if (depth === 0 && ch === ',') {
      parts.push(current);
      current = '';
      continue;
    } else if (depth === 0 && ch === '\n') {
      const t = current.trim();
      if (t !== '' && !t.endsWith('=')) break;
    }
    current += ch;
  }
  parts.push(current);
  const names: { name: string; text: string }[] = [];
  for (const part of parts) {
    const m = new RegExp(`^\\s*(${IDENT})\\s*(?::|=|$)`).exec(part);
    if (m?.[1] !== undefined) names.push({ name: m[1], text: part });
  }
  return names;
}

const IDENT = '[A-Za-z_$][\\w$]*';
const SPEC = `['"]([^'"]+)['"]`;

function namedList(list: string): { local: string; exported: string; type: boolean }[] {
  return list
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => {
      const type = /^type\s+/.test(part);
      const clean = part.replace(/^type\s+/, '');
      const [a = '', b] = clean.split(/\s+as\s+/);
      return { local: a.trim(), exported: (b ?? a).trim(), type };
    });
}

/** Top-level imports and exports read with regular expressions — the fallback without `typescript`. */
export function createRegexReader(): CodeReader {
  return {
    id: 'regex',
    extensions: JS_EXTENSIONS,
    read(_file: string, raw: string): FileFacts {
      const text = stripComments(raw);
      const exports: ExportFact[] = [];
      const imports: ImportFact[] = [];

      for (const m of text.matchAll(new RegExp(`^\\s*import\\s+(?:type\\s+)?([^'"]*?)\\s*from\\s*${SPEC}`, 'gm'))) {
        const clause = m[1] ?? '';
        const names: string[] = [];
        const def = new RegExp(`^(${IDENT})\\s*(?:,|$)`).exec(clause.trim());
        if (def && def[1] !== 'type') names.push('default');
        if (/\*\s*as\s+/.test(clause)) names.push('*');
        const braces = /\{([^}]*)\}/.exec(clause);
        if (braces) for (const n of namedList(braces[1] ?? '')) names.push(n.local);
        imports.push({ specifier: m[2] ?? '', names, resolved: null });
      }
      for (const m of text.matchAll(new RegExp(`^\\s*import\\s*${SPEC}`, 'gm'))) {
        imports.push({ specifier: m[1] ?? '', names: [], resolved: null });
      }
      for (const m of text.matchAll(new RegExp(`^\\s*export\\s+(?:type\\s+)?\\*\\s*(?:as\\s+(${IDENT})\\s*)?from\\s*${SPEC}`, 'gm'))) {
        const from = m[2] ?? '';
        exports.push({ name: m[1] ?? '*', kind: 'reexport', from });
        imports.push({ specifier: from, names: ['*'], resolved: null });
      }
      for (const m of text.matchAll(new RegExp(`^\\s*export\\s+(type\\s+)?\\{([^}]*)\\}\\s*(?:from\\s*${SPEC})?`, 'gm'))) {
        const list = namedList(m[2] ?? '');
        const from = m[3];
        if (from !== undefined) {
          for (const n of list) exports.push({ name: n.exported, kind: 'reexport', from });
          imports.push({ specifier: from, names: list.map((n) => n.local), resolved: null });
        } else {
          for (const n of list) {
            exports.push({ name: n.exported, kind: n.exported === 'default' ? 'default' : m[1] || n.type ? 'type' : 'value' });
          }
        }
      }
      for (const m of text.matchAll(/^\s*export\s+default\b(\s+(?:async\s+)?(?:function|class|abstract\s+class)\b)?/gm)) {
        exports.push({ name: 'default', kind: 'default', ...(m[1] === undefined ? {} : { signature: signatureText(jsHead(text, m.index ?? 0, 'decl')) }) });
      }
      for (const m of text.matchAll(new RegExp(`^\\s*export\\s+(?:declare\\s+)?(?:async\\s+)?(?:function\\*?|class|enum|const\\s+enum|abstract\\s+class)\\s+(${IDENT})`, 'gm'))) {
        exports.push({ name: m[1] ?? '', kind: 'value', signature: signatureText(jsHead(text, m.index ?? 0, 'decl')) });
      }
      for (const m of text.matchAll(/^\s*export\s+(?:declare\s+)?(const|let|var)\s+(?!enum\b)/gm)) {
        const start = (m.index ?? 0) + m[0].length;
        declaredNames(text, start).forEach((d, i) => {
          // the first declarator is read from the source (generics with commas); the others from their own text
          const head = i === 0 ? jsHead(text, start, 'var') : jsHead(d.text, 0, 'var');
          exports.push({ name: d.name, kind: 'value', signature: signatureText(`${m[1] ?? 'const'} ${head}`) });
        });
      }
      for (const m of text.matchAll(new RegExp(`^\\s*export\\s+(?:declare\\s+)?(type|interface)\\s+(${IDENT})`, 'gm'))) {
        const mode = m[1] === 'type' ? 'type' : 'decl';
        exports.push({ name: m[2] ?? '', kind: 'type', signature: signatureText(jsHead(text, m.index ?? 0, mode)) });
      }
      return { exports, imports };
    },
  };
}
