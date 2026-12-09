import { STEPS_DIR } from './codex.js';
import { MaestroError } from './errors.js';
import { splitFrontmatter } from './frontmatter.js';

/** Where an agent keeps skills and subagents (Antigravity, Cursor); flow rules always go to `.maestrokit/steps/`. */
export interface AgentLayout {
  readonly skillsDir: string;
  readonly agentsDir: string;
}

/** Paths and the conventions file of the Claude Code text → an agent layout; `/mk-x` commands stay. */
export function rewriteForLayout(text: string, layout: AgentLayout): string {
  return text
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
