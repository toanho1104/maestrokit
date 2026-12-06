import { stringify } from 'yaml';
import { MaestroError } from './errors.js';
import { splitFrontmatter } from './frontmatter.js';

/** Codex project skills: `.agents/skills/<name>/SKILL.md`, run by `$name`. */
export const CODEX_SKILLS_DIR = '.agents/skills';
export const CODEX_RULES_PATH = '.codex/rules/maestrokit.rules';
/** Step skills and step files of every agent (not in any skill menu); install-set re-exports it. */
export const STEPS_DIR = '.maestrokit/steps';
/** Keeps every installed skill out of implicit use: flows run only when typed as `$name`. */
export const OPENAI_YAML_PATH = 'agents/openai.yaml';
export const OPENAI_YAML = 'policy:\n  allow_implicit_invocation: false\n';
/** `rules/mk-rules.md` has no description of its own. */
export const MK_RULES_DESCRIPTION = 'maestrokit flow rules — read before step 1 of every $mk- flow.';

/** Put at the top of every flow skill: what differs from Claude Code. */
export const CODEX_FLOW_BLOCK = [
  '> **Codex.** Before step 1, read `.maestrokit/steps/mk-rules.md` (the flow rules); they apply until the flow ends.',
  '> To start mk-tester, spawn a generic subagent with no conversation history (a fresh context) and send it:',
  '> "You are mk-tester: read `.maestrokit/steps/mk-tester.md`, then <the step message>". When `Tester model:` is not',
  '> `inherit`, ask for that model in the spawn request. If you cannot spawn a subagent, do the tester step yourself and',
  '> put `⚠ tester not independent` on the first line of the report.',
  '> Where this flow says `/clear`, start a new chat instead and type the flow again: it continues from `Next:` in `status.md`.',
  '',
].join('\n');

/** Paths, command names and the conventions file of the Claude Code text → the Codex layout. */
export function rewriteForCodex(text: string): string {
  return text
    .replace(/\.claude\/commands\/(mk-[a-z0-9-]+)\.md/g, (_m, name: string) => `${CODEX_SKILLS_DIR}/${name}/SKILL.md`)
    // the flow rules and the tester are step files on Codex, not `$` skills
    .replace(/\.claude\/(?:rules|agents)\/(mk-[a-z0-9-]+)\.md/g, (_m, name: string) => `${STEPS_DIR}/${name}.md`)
    .replace(/\.claude\/skills\//g, () => `${CODEX_SKILLS_DIR}/`)
    .replace(/(^|[\s`(])\/mk-/gm, (_m, pre: string) => `${pre}$mk-`)
    .replace(/\$ARGUMENTS/g, () => 'the request after the skill name')
    .replace(/`CLAUDE\.md`/g, () => '`AGENTS.md`'); // project conventions file
}

/** Step text without the notes only Codex needs (`` (`$mk-x` on Codex)``, ``; `$…` on Codex``): for installs without Codex. */
export function stripCodexNotes(text: string): string {
  return text.replace(/ \(`\$mk-[a-z0-9-]+` on Codex\)/g, '').replace(/; `\$…` on Codex/g, '');
}

/** A step file for Codex (`mk-rules.md`, `mk-tester.md`): the source body rewritten, without frontmatter. */
export function codexStepText(text: string, file: string): string {
  let split: ReturnType<typeof splitFrontmatter>;
  try {
    split = splitFrontmatter(text.replace(/\r\n/g, '\n'));
  } catch (error) {
    throw new MaestroError('PACKAGE_CONTENT_INVALID', 'Content file has invalid frontmatter', { paths: [file], cause: error });
  }
  return rewriteForCodex((split?.body ?? text).replace(/^\n+/, ''));
}

/** SKILL.md with only `name` and `description` in the frontmatter (LF). */
export function codexSkillText(name: string, description: string, body: string): string {
  return `---\n${stringify({ name, description }, { lineWidth: 0 })}---\n${body}`;
}

export type CodexSourceKind = 'flow' | 'skill' | 'rules' | 'agent';

/** The Codex SKILL.md made from a command, skill, rule or agent file of the package. */
export function codexSkillFromSource(kind: CodexSourceKind, name: string, text: string, file: string): string {
  let split: ReturnType<typeof splitFrontmatter>;
  try {
    split = splitFrontmatter(text);
  } catch (error) {
    throw new MaestroError('PACKAGE_CONTENT_INVALID', 'Content file has invalid frontmatter', { paths: [file], cause: error });
  }
  const data = (split?.data ?? {}) as Record<string, unknown>;
  const body = split?.body ?? text;
  let description: string;
  if (kind === 'rules') description = MK_RULES_DESCRIPTION;
  else if (typeof data.description === 'string' && data.description !== '') description = rewriteForCodex(data.description);
  else throw new MaestroError('PACKAGE_CONTENT_INVALID', 'Content file has no "description" text in its frontmatter', { paths: [file] });
  const rewritten = rewriteForCodex(body.replace(/\r\n/g, '\n'));
  return codexSkillText(name, description, kind === 'flow' ? `\n${CODEX_FLOW_BLOCK}${rewritten.replace(/^\n+/, '\n')}` : rewritten);
}

/** `.codex/rules/maestrokit.rules`: one allow `prefix_rule` per command prefix. */
export function codexRulesText(prefixes: readonly string[]): string {
  const rules = prefixes.map((p) => {
    const words = p.split(' ').filter((w) => w !== '').map((w) => JSON.stringify(w));
    return `prefix_rule(pattern=[${words.join(', ')}], decision="allow")`;
  });
  return ['# Commands the maestrokit flows run without asking. Installed by maestrokit; removed by maestrokit uninstall.', ...rules, ''].join('\n');
}
