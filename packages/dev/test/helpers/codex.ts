import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { runInit, type InitSummary } from '@maestrokit/core/commands/init.js';
import { frontmatterOf, processSkillNames, sourceCommandFiles } from './content.js';
import { createTestIo, type TestIo } from './io.js';
import { FIXED_NOW } from './project.js';
import { REPO_ROOT } from './temp.js';
import { pkgWith } from './update.js';

/** Codex support: helpers for init / update / uninstall with `--agent codex|both`. */

/** Local copy of the agent id so this helper does not import the module under test. Changed for Antigravity support: + antigravity. Changed for Cursor support: + cursor. */
export type Agent = 'claude' | 'codex' | 'antigravity' | 'cursor';

export const CLAUDE_DONE_LINE = 'Done. Type `/mk-feat <description>` to start.';
export const CODEX_DONE_LINE = 'Done. Type `$mk-feat <description>` to start.';
export const MK_RULES_DESCRIPTION = 'maestrokit flow rules — read before step 1 of every $mk- flow.';
export const AGENTS_OPEN = '<!-- >>> maestrokit -->';
export const AGENTS_CLOSE = '<!-- <<< maestrokit -->';
export const TRACKED_NOTE = 'AGENTS.md is tracked by git — the maestrokit block shows in your diff';
export const CODEX_RULES_REL = '.codex/rules/maestrokit.rules';

/** Allow prefixes (same list as the Claude allow rules, see init-settings.test.ts). */
export const ALWAYS_PREFIXES = ['npx maestrokit', 'git status', 'git diff', 'git log', 'git show', 'git ls-files', 'git hash-object', 'git rev-parse', 'tail', 'grep'];
/** Removed for git-required init (BR2): RN_PREFIXES / FLUTTER_PREFIXES — init seeds no commands, so only the always prefixes are allowed. */

/** A command-like `/mk-x` (after start, whitespace, backtick or `(`), not a path segment. */
export const COMMAND_REF = /(^|[\s`(])\/mk-[a-z]/m;

/** Calls runInit in-process (non-TTY Io) with an explicit agent list. */
export async function initAgents(
  projectDir: string,
  agents: readonly Agent[],
  o: { version?: string; contentRoot?: string } = {},
): Promise<{ result: InitSummary; out: TestIo }> {
  const out = createTestIo(projectDir);
  const result = await runInit({
    cwd: projectDir,
    io: out.io,
    signal: new AbortController().signal,
    pkg: await pkgWith(o.version),
    now: () => FIXED_NOW,
    agents: [...agents],
    ...(o.contentRoot === undefined ? {} : { contentRoot: o.contentRoot }),
  });
  return { result, out };
}

/** Runs initAgents and returns the rejection (fails the test when init resolves). */
export async function initAgentsRejects(projectDir: string, agents: readonly Agent[]): Promise<unknown> {
  try {
    await initAgents(projectDir, agents);
  } catch (error) {
    return error;
  }
  throw new Error('expected runInit to reject, but it resolved');
}

/** Flow skill names from commands/mk-*.md. */
export async function flowNames(): Promise<string[]> {
  return (await sourceCommandFiles()).map((f) => path.posix.basename(f, '.md')).sort();
}

/**
 * Expected `.agents/skills/<name>` folders: the 6 flows + the given stack skills (not mk-ask).
 * Changed for step skills out (BR2, BR4): process skills, mk-rules and mk-tester are step files under `.maestrokit/steps/`.
 * Changed for git-required init (BR2): init installs no stack skill; pass the skills added later (learn step / `skills add`).
 */
export async function expectedCodexSkills(extra: readonly string[] = []): Promise<string[]> {
  return [...new Set([...(await flowNames()), ...extra])].sort();
}

/** Step folders under `.maestrokit/steps/` (both agents): the process skills. */
export const expectedStepSkills = (): Promise<string[]> => processSkillNames();

/** Codex-only step files: the flow rules and the tester brief (BR2). */
export const CODEX_STEP_FILES = ['.maestrokit/steps/mk-rules.md', '.maestrokit/steps/mk-tester.md'] as const;

/** Frontmatter of a markdown text parsed as YAML ({} when there is none). */
export function parsedFrontmatter(text: string): Record<string, unknown> {
  const fm = frontmatterOf(text.replace(/\r\n/g, '\n'));
  if (fm === null) return {};
  return (parse(fm) ?? {}) as Record<string, unknown>;
}

/** Text after the frontmatter. */
export function bodyOf(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '');
}

/** `/mk-x` → `$mk-x` where it is a command (independent of src/). */
export const commandsToCodex = (t: string): string => t.replace(/(^|[\s`(])\/mk-/g, (_m, pre: string) => `${pre}$mk-`);

/** Source description of a Codex skill (the frontmatter `description` of its source file). */
export async function sourceDescription(rel: string): Promise<string> {
  const text = await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');
  const d = parsedFrontmatter(text).description;
  if (typeof d !== 'string') throw new Error(`${rel}: no description`);
  return d;
}

/** Every `prefix_rule(pattern=[…], decision="allow")` of a rules text, as word lists. */
export function prefixRulePatterns(text: string): string[][] {
  const out: string[][] = [];
  const re = /prefix_rule\(\s*pattern\s*=\s*(\[[^\]]*\])\s*,\s*decision\s*=\s*"allow"\s*\)/g;
  for (const m of text.matchAll(re)) out.push(JSON.parse(m[1] ?? '[]') as string[]);
  return out;
}

/** Lines between the AGENTS.md markers ('' joined), or null when there is no block. */
export function agentsBlockBody(text: string): string | null {
  const t = text.replace(/\r\n/g, '\n');
  const start = t.indexOf(AGENTS_OPEN);
  const end = t.indexOf(AGENTS_CLOSE);
  if (start < 0 || end < start) return null;
  return t.slice(start + AGENTS_OPEN.length, end);
}

export const count = (text: string, needle: string): number => text.split(needle).length - 1;
