import { parse } from 'yaml';

/**
 * Independent view of a SKILL.md (not through src/core): the YAML frontmatter as data, its keys in order,
 * and the body after the closing `---` line, byte for byte. Accepts CRLF in the source.
 */
export interface SkillMdParts {
  readonly keys: string[];
  readonly data: Record<string, unknown>;
  readonly body: string;
}

export function skillMdParts(text: string): SkillMdParts | null {
  const m = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (m === null) return null;
  const data = (parse(m[1] ?? '') ?? {}) as Record<string, unknown>;
  return { keys: Object.keys(data), data, body: text.slice(m[0].length) };
}

/** The five keys every installed SKILL.md has, in this order (BR5). */
export const INSTALLED_SKILL_KEYS = ['name', 'description', 'version', 'disable-model-invocation', 'user-invocable'];

/**
 * Installed form of a `skillMd(name, body)` test source (test/helpers/update.ts): `kind` and `tier` dropped,
 * the two flags added after `version`, body unchanged. Exact bytes are the contract (yaml stringify, LF).
 */
export function asInstalledSkillMd(source: string): string {
  const from = 'kind: role\ntier: 1\nversion: 1.0.0\n---\n';
  if (!source.includes(from)) throw new Error(`not a skillMd() source:\n${source}`);
  return source.replace(from, 'version: 1.0.0\ndisable-model-invocation: true\nuser-invocable: false\n---\n');
}

/**
 * Strict check that `installed` is the installed form of the SKILL.md `source` (BR5): exactly the five keys in order,
 * `name` / `description` / `version` equal to the source's, the two flags, and the body byte for byte.
 * Returns a list of mismatches (empty = ok), so a test can `expect(...).toEqual([])` and see every difference.
 */
export function installedSkillMdMismatches(installed: string, source: string): string[] {
  const out = skillMdParts(installed);
  const src = skillMdParts(source);
  if (src === null) return ['source has no frontmatter'];
  if (out === null) return ['installed file has no frontmatter'];
  const bad: string[] = [];
  if (JSON.stringify(out.keys) !== JSON.stringify(INSTALLED_SKILL_KEYS)) bad.push(`keys ${JSON.stringify(out.keys)}`);
  for (const k of ['name', 'description', 'version']) {
    if (out.data[k] !== src.data[k]) bad.push(`${k} ${JSON.stringify(out.data[k])} != source ${JSON.stringify(src.data[k])}`);
  }
  if (out.data['disable-model-invocation'] !== true) bad.push('disable-model-invocation is not true');
  if (out.data['user-invocable'] !== false) bad.push('user-invocable is not false');
  if (out.body !== src.body) bad.push('body differs from the source body');
  return bad;
}
