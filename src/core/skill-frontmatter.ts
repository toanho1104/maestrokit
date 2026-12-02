import { parse, stringify } from 'yaml';
import { MaestroError } from './errors.js';

const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const KEPT = ['name', 'description', 'version'] as const;

/**
 * The SKILL.md text init installs: frontmatter with only `name`, `description`, `version` and the two flags
 * that hide the skill outside the flow (LF); the body after the closing `---` line is kept byte for byte.
 */
export function installedSkillText(text: string, file: string): string {
  const invalid = (why: string): MaestroError =>
    new MaestroError('PACKAGE_CONTENT_INVALID', `Skill file ${why}`, { paths: [file] });
  const match = FRONTMATTER.exec(text);
  if (match === null) throw invalid('has no frontmatter');
  let data: unknown;
  try {
    data = parse(match[1] ?? '');
  } catch (error) {
    throw new MaestroError('PACKAGE_CONTENT_INVALID', 'Skill file has invalid frontmatter', { paths: [file], cause: error });
  }
  if (typeof data !== 'object' || data === null) throw invalid('has no frontmatter keys');
  const source = data as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const key of KEPT) {
    const value = source[key];
    if (typeof value !== 'string' || value === '') throw invalid(`has no "${key}" text in its frontmatter`);
    kept[key] = value;
  }
  const frontmatter = stringify(
    { ...kept, 'disable-model-invocation': true, 'user-invocable': false },
    { lineWidth: 0 },
  );
  return `---\n${frontmatter}---\n${text.slice(match[0].length)}`;
}
