import { STEPS_DIR } from './codex.js';
import { MaestroError } from './errors.js';
import { splitFrontmatter } from './frontmatter.js';

/** Where an agent keeps skills and subagents (Antigravity, Cursor); flow rules always go to `.maestrokit/steps/`. */
export interface AgentLayout {
  readonly skillsDir: string;
  readonly agentsDir: string;
}

/** The three parts of a flow block: the pointer to the flow rules, the mk-tester start, and the `/clear` note. */
export interface FlowBlockParts {
  readonly rules: string;
  readonly tester: string;
  readonly clear: string;
}

/** The whole block, as every flow skill with a tester carried it. */
export function joinFlowBlock(p: FlowBlockParts): string {
  return [p.rules, p.tester, p.clear, ''].join('\n');
}

/** Which flows (by name) start a tester and which read the flow rules; the edition decides, the engine holds no name. */
export interface FlowSelect {
  readonly tester: readonly string[];
  readonly rules: readonly string[];
}

/**
 * The block a flow skill starts with, by flow name: a tester flow gets all three parts; a flow in `rules` the rules
 * pointer and the `/clear` note (no tester); any other flow only the `/clear` note, and only when its text mentions
 * `/clear`. Without `flows` every flow gets all three parts. Empty string = no block.
 */
export function flowBlockFor(name: string, parts: FlowBlockParts, body: string, flows?: FlowSelect): string {
  if (flows === undefined || flows.tester.includes(name)) return joinFlowBlock(parts);
  if (flows.rules.includes(name)) return [parts.rules, parts.clear, ''].join('\n');
  return body.includes('/clear') ? [parts.clear, ''].join('\n') : '';
}

/** Drops the sentence that tells Claude Code when it loads its rules file; other agents read the rules by the block instead. */
export function dropRuleLoading(text: string): string {
  return text.replace(/ ?The flow rules in `[^`]*` load when the flow touches `[^`]*`; they apply until this flow ends\./g, '');
}

/** Paths and the conventions file of the Claude Code text → an agent layout; `/mk-x` commands stay. */
export function rewriteForLayout(text: string, layout: AgentLayout): string {
  return dropRuleLoading(text)
    .replace(/\.claude\/commands\/(mk-[a-z0-9-]+)\.md/g, (_m, name: string) => `${layout.skillsDir}/${name}/SKILL.md`)
    .replace(/\.claude\/agents\/(mk-[a-z0-9-]+)\.md/g, (_m, name: string) => `${layout.agentsDir}/${name}.md`)
    // the flow rules are a step file, read by every flow skill
    .replace(/\.claude\/rules\/(mk-[a-z0-9-]+)\.md/g, (_m, name: string) => `${STEPS_DIR}/${name}.md`)
    .replace(/\.claude\/skills\//g, () => `${layout.skillsDir}/`)
    .replace(/\$ARGUMENTS/g, () => 'the request after the skill name')
    .replace(/`CLAUDE\.md`/g, () => '`AGENTS.md`'); // project conventions file
}

/** Frontmatter data and body of a package content file (LF); bad frontmatter → PACKAGE_CONTENT_INVALID. */
export function splitSource(text: string, file: string): { data: Record<string, unknown>; body: string } {
  const lf = text.replace(/\r\n/g, '\n');
  let parts: ReturnType<typeof splitFrontmatter>;
  try {
    parts = splitFrontmatter(lf);
  } catch (error) {
    throw new MaestroError('PACKAGE_CONTENT_INVALID', 'Content file has invalid frontmatter', { paths: [file], cause: error });
  }
  return { data: (parts?.data ?? {}) as Record<string, unknown>, body: parts?.body ?? lf };
}

/** The source's `description`, rewritten; missing or empty → PACKAGE_CONTENT_INVALID. */
export function sourceDescription(data: Record<string, unknown>, file: string, rewrite: (s: string) => string): string {
  if (typeof data.description === 'string' && data.description !== '') return rewrite(data.description);
  throw new MaestroError('PACKAGE_CONTENT_INVALID', 'Content file has no "description" text in its frontmatter', { paths: [file] });
}
