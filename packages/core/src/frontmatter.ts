import { parse } from 'yaml';

const OPEN = /^\uFEFF?---[ \t]*\r?\n/;
const CLOSE = /^---[ \t]*(?:\r?\n|$)/m;

/**
 * Splits a Markdown file into its `---` YAML frontmatter and the body. Accepts CRLF and a BOM
 * (Windows checkouts). Returns null when the file has no frontmatter; invalid YAML throws the
 * `yaml` parser error so the caller can name the file.
 */
export function splitFrontmatter(text: string): { readonly data: unknown; readonly body: string } | null {
  const open = OPEN.exec(text);
  if (open === null) return null;
  const rest = text.slice(open[0].length);
  const close = CLOSE.exec(rest);
  if (close === null) return null;
  const yamlText = rest.slice(0, close.index);
  // YAML 1.2 core schema: `version: 1.0.0` stays a string, `tier: 3` becomes a number.
  const data: unknown = parse(yamlText);
  return { data: data ?? {}, body: rest.slice(close.index + close[0].length) };
}
