import { stringify } from 'yaml';
import { flowBlockFor, joinFlowBlock, rewriteForLayout, sourceDescription, splitSource, type FlowBlockParts, type FlowSelect } from './agent-text.js';
import { codexSkillText, CODEX_SKILLS_DIR } from './codex.js';

/** Antigravity workspace skills share Codex's folder: `.agents/skills/<name>/SKILL.md`, typed as `/<name>`. */
export const ANTIGRAVITY_SKILLS_DIR = CODEX_SKILLS_DIR;
/** Workspace subagents: `.agents/agents/<name>.md`, started with `invoke_subagent`. */
export const ANTIGRAVITY_AGENTS_DIR = '.agents/agents';
/** Tools of the tester subagent (the docs' default is `[]`); names from the Antigravity docs. */
export const ANTIGRAVITY_TESTER_TOOLS = ['read_file', 'edit_file', 'write_file', 'run_command'];

/** Put at the top of every flow skill: what differs from Claude Code. */
const ANTIGRAVITY_BLOCK_PARTS: FlowBlockParts = {
  rules: '> **Antigravity.** Before step 1, read `.maestrokit/steps/mk-rules.md` (the flow rules); they apply until the flow ends.',
  tester: [
    '> Start mk-tester with `invoke_subagent` (the `mk-tester` subagent, a fresh context with no conversation history) and',
    '> send it the step message. If you cannot start it, do the tester step yourself and put `⚠ tester not independent`',
    '> on the first line of the report.',
    '> The mk-tester model is `model:` in `.agents/agents/mk-tester.md` (edit it there); `Tester model:` / `testerModel` does not apply on this agent.',
  ].join('\n'),
  clear: '> Where this flow says `/clear`, start a new chat instead and type the flow again: it continues from `Next:` in `status.md`.',
};
export const ANTIGRAVITY_FLOW_BLOCK = joinFlowBlock(ANTIGRAVITY_BLOCK_PARTS);

/** Paths and the conventions file of the Claude Code text → the Antigravity layout; `/mk-x` commands stay. */
export function rewriteForAntigravity(text: string): string {
  return rewriteForLayout(text, { skillsDir: ANTIGRAVITY_SKILLS_DIR, agentsDir: ANTIGRAVITY_AGENTS_DIR });
}

const description = (data: Record<string, unknown>, file: string): string => sourceDescription(data, file, rewriteForAntigravity);

/** The Antigravity SKILL.md made from a command (flow: typed only, starts with the Antigravity block) or a skill. */
export function antigravitySkillFromSource(kind: 'flow' | 'skill', name: string, text: string, file: string, flows?: FlowSelect): string {
  const { data, body } = splitSource(text, file);
  const rewritten = rewriteForAntigravity(body);
  if (kind === 'skill') return codexSkillText(name, description(data, file), rewritten);
  const block = flowBlockFor(name, ANTIGRAVITY_BLOCK_PARTS, rewritten, flows);
  return codexSkillText(name, `Run only when the user types /${name}. ${description(data, file)}`, block === '' ? rewritten : `\n${block}${rewritten.replace(/^\n+/, '\n')}`);
}

/** `.agents/agents/<name>.md`: a subagent only (not a main agent), the parent's model, file and command tools. */
export function antigravityAgentText(name: string, text: string, file: string): string {
  const { data, body } = splitSource(text, file);
  const fm = { name, description: description(data, file), tools: ANTIGRAVITY_TESTER_TOOLS, subagent: true, mainAgent: false, model: 'inherit' };
  return `---\n${stringify(fm, { lineWidth: 0 })}---\n${rewriteForAntigravity(body)}`;
}

/** A step file for Antigravity (`mk-rules.md`): the source body rewritten, without frontmatter. */
export function antigravityStepText(text: string, file: string): string {
  return rewriteForAntigravity(splitSource(text, file).body.replace(/^\n+/, ''));
}
