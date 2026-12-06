import { stringify } from 'yaml';
import { rewriteForLayout, sourceDescription, splitSource } from './agent-text.js';

/** Cursor project skills: `.cursor/skills/<name>/SKILL.md`, typed as `/<name>`. */
export const CURSOR_SKILLS_DIR = '.cursor/skills';
/** Project subagents: `.cursor/agents/<name>.md` (they win over `.claude/agents/` on a name clash). */
export const CURSOR_AGENTS_DIR = '.cursor/agents';

/** Put at the top of every flow skill: what differs from Claude Code. */
export const CURSOR_FLOW_BLOCK = [
  '> **Cursor.** Before step 1, read `.maestrokit/steps/mk-rules.md` (the flow rules); they apply until the flow ends.',
  '> Start mk-tester as the `mk-tester` subagent (`.cursor/agents/mk-tester.md`; a fresh context with no conversation',
  '> history) and send it the step message. If you cannot start it, do the tester step yourself and put',
  '> `⚠ tester not independent` on the first line of the report.',
  '> The mk-tester model is `model:` in `.cursor/agents/mk-tester.md` (edit it there); `Tester model:` / `testerModel` does not apply on this agent.',
  '> Where this flow says `/clear`, start a new chat instead and type the flow again: it continues from `Next:` in `status.md`.',
  '',
].join('\n');

/** Paths and the conventions file of the Claude Code text → the Cursor layout; `/mk-x` commands stay. */
export function rewriteForCursor(text: string): string {
  return rewriteForLayout(text, { skillsDir: CURSOR_SKILLS_DIR, agentsDir: CURSOR_AGENTS_DIR });
}

const description = (data: Record<string, unknown>, file: string): string => sourceDescription(data, file, rewriteForCursor);

const withFrontmatter = (data: Record<string, unknown>, body: string): string => `---\n${stringify(data, { lineWidth: 0 })}---\n${body}`;

/** The Cursor SKILL.md made from a command (flow: only when typed, starts with the Cursor block) or a skill. */
export function cursorSkillFromSource(kind: 'flow' | 'skill', name: string, text: string, file: string): string {
  const { data, body } = splitSource(text, file);
  const rewritten = rewriteForCursor(body);
  if (kind === 'skill') return withFrontmatter({ name, description: description(data, file) }, rewritten);
  return withFrontmatter(
    { name, description: description(data, file), 'disable-model-invocation': true },
    `\n${CURSOR_FLOW_BLOCK}${rewritten.replace(/^\n+/, '\n')}`,
  );
}

/** `.cursor/agents/<name>.md`: the parent's model, may write (it writes tests). */
export function cursorAgentText(name: string, text: string, file: string): string {
  const { data, body } = splitSource(text, file);
  return withFrontmatter({ name, description: description(data, file), model: 'inherit' }, rewriteForCursor(body));
}

/** A step file for Cursor (`mk-rules.md`): the source body rewritten, without frontmatter. */
export function cursorStepText(text: string, file: string): string {
  return rewriteForCursor(splitSource(text, file).body.replace(/^\n+/, ''));
}
