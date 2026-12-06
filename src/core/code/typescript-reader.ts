import type * as TS from 'typescript';
import { JS_EXTENSIONS, jsHead, signatureText, type CodeReader, type ExportFact, type FileFacts, type ImportFact, type JsHeadMode } from './reader.js';

export type TypescriptApi = typeof TS;

function scriptKind(ts: TypescriptApi, file: string): TS.ScriptKind {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (file.endsWith('.js')) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function hasModifier(ts: TypescriptApi, node: TS.Node, kind: TS.SyntaxKind): boolean {
  const mods = (ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined) ?? [];
  return mods.some((m) => m.kind === kind);
}

/** Top-level imports and exports read with the project's TypeScript parser. */
export function createTypescriptReader(ts: TypescriptApi): CodeReader {
  return {
    id: 'typescript',
    extensions: JS_EXTENSIONS,
    read(file: string, text: string): FileFacts {
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, scriptKind(ts, file));
      const exports: ExportFact[] = [];
      const imports: ImportFact[] = [];
      for (const st of sf.statements) {
        if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
          const names: string[] = [];
          const clause = st.importClause;
          if (clause?.name) names.push('default');
          const nb = clause?.namedBindings;
          if (nb && ts.isNamespaceImport(nb)) names.push('*');
          if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) names.push((el.propertyName ?? el.name).text);
          imports.push({ specifier: st.moduleSpecifier.text, names, resolved: null });
          continue;
        }
        if (ts.isExportDeclaration(st)) {
          const from = st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier) ? st.moduleSpecifier.text : undefined;
          const clause = st.exportClause;
          if (from !== undefined) {
            const names: string[] = [];
            if (clause === undefined || ts.isNamespaceExport(clause)) {
              exports.push({ name: clause ? clause.name.text : '*', kind: 'reexport', from });
              names.push('*');
            } else {
              for (const el of clause.elements) {
                exports.push({ name: el.name.text, kind: 'reexport', from });
                names.push((el.propertyName ?? el.name).text);
              }
            }
            imports.push({ specifier: from, names, resolved: null });
          } else if (clause && ts.isNamedExports(clause)) {
            for (const el of clause.elements) {
              const name = el.name.text;
              exports.push({ name, kind: name === 'default' ? 'default' : st.isTypeOnly || el.isTypeOnly ? 'type' : 'value' });
            }
          }
          continue;
        }
        if (ts.isExportAssignment(st)) {
          if (!st.isExportEquals) exports.push({ name: 'default', kind: 'default' });
          continue;
        }
        if (!hasModifier(ts, st, ts.SyntaxKind.ExportKeyword)) continue;
        const head = (node: TS.Node, mode: JsHeadMode): string => signatureText(jsHead(text, node.getStart(sf), mode));
        if (hasModifier(ts, st, ts.SyntaxKind.DefaultKeyword)) {
          exports.push({ name: 'default', kind: 'default', signature: head(st, 'decl') });
        } else if (ts.isVariableStatement(st)) {
          const flags = st.declarationList.flags;
          const keyword = flags & ts.NodeFlags.Const ? 'const' : flags & ts.NodeFlags.Let ? 'let' : 'var';
          for (const d of st.declarationList.declarations) {
            if (!ts.isIdentifier(d.name)) continue;
            exports.push({ name: d.name.text, kind: 'value', signature: signatureText(`${keyword} ${jsHead(text, d.getStart(sf), 'var')}`) });
          }
        } else if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) {
          exports.push({ name: st.name.text, kind: 'type', signature: head(st, ts.isTypeAliasDeclaration(st) ? 'type' : 'decl') });
        } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) {
          exports.push({ name: st.name.text, kind: 'value', signature: head(st, 'decl') });
        }
      }
      return { exports, imports };
    },
  };
}
