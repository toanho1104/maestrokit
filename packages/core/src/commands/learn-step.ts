import { isCancel, multiselect, select } from '@clack/prompts';
import { AGENT_LABEL, type AgentId } from '../agents.js';
import type { Edition } from '../edition.js';
import { buildMap } from '../code-map.js';
import { plural } from '../install-set.js';
import type { PackageInfo } from '../package.js';
import { isInteractive, symbols, type Io } from '../lib/output.js';
import { detectWithSuggestions, uncoveredNotice } from './detect.js';
import { runUpdate } from './update.js';

/** What `init` does after the install: the tool part of a learn, then the command to type in the agent. */
export type LearnMode = 'deep' | 'shallow' | 'skip';

const MODES: readonly LearnMode[] = ['deep', 'shallow', 'skip'];
/** From this many source files the prompt suggests Shallow (as the old learn hint). */
export const LEARN_DEFAULT_MIN_FILES = 20;
export const LEARN_FLAG_ERROR = '--learn must be deep, shallow or skip';

/** `--learn <mode>` → the mode, or null for anything else (usage error). */
export function parseLearnFlag(value: string): LearnMode | null {
  return (MODES as readonly string[]).includes(value) ? (value as LearnMode) : null;
}

/** No `--learn`: asks in a terminal (default Shallow for a project with code, else Skip); otherwise, or on Ctrl-C, skip. */
export async function chooseLearn(io: Io, sourceFiles: number, edition: Edition): Promise<LearnMode> {
  const command = edition.learnCommand;
  if (command === null) return 'shallow';
  if (!isInteractive(io)) return 'skip';
  const answer = await select<LearnMode>({
    message: 'Learn this project now?',
    options: [
      { value: 'deep', label: 'Deep learn', hint: `code map + stack skills now, then /${command}-deep writes a note per module you pick` },
      { value: 'shallow', label: 'Shallow learn', hint: `code map + stack skills now, then /${command}-shallow writes the index, structure and commands` },
      { value: 'skip', label: 'Skip', hint: `nothing more now; run ${edition.name} detect and /${command}-shallow later` },
    ],
    initialValue: sourceFiles >= LEARN_DEFAULT_MIN_FILES ? 'shallow' : 'skip',
  });
  return isCancel(answer) ? 'skip' : answer;
}

/** The learn command as typed in each agent. */
function learnCommand(agent: AgentId, mode: Exclude<LearnMode, 'skip'>, edition: Edition): string | null {
  return edition.learnCommand === null ? null : `${agent === 'codex' ? '$' : '/'}${edition.learnCommand}-${mode}`;
}

/** Each distinct learn command once (`/` agents share one); labels only when the agents type different commands. */
function typedCommands(agents: readonly AgentId[], mode: Exclude<LearnMode, 'skip'>, edition: Edition): string {
  const byCommand = new Map<string, string[]>();
  for (const a of agents) {
    const cmd = learnCommand(a, mode, edition);
    if (cmd === null) continue;
    byCommand.set(cmd, [...(byCommand.get(cmd) ?? []), AGENT_LABEL[a]]);
  }
  const several = byCommand.size > 1;
  return [...byCommand].map(([cmd, labels]) => `\`${cmd}\`${several ? ` (${labels.join(', ')})` : ''}`).join(' or ');
}

/** Lines printed after a skipped learn step. */
function skipLines(agents: readonly AgentId[], edition: Edition): string[] {
  if (edition.learnCommand === null) return [`Later: \`npx ${edition.name} detect\` suggests stack skills for this project.`];
  return [`Later: \`npx ${edition.name} detect\` suggests stack skills for this project,`, `then type ${typedCommands(agents, 'shallow', edition)} to build the knowledge tree.`];
}

/**
 * One line naming the stack skills `detect` suggests and the command that installs them; null when the project has no
 * detected stack or detection fails. `init` prints it when it skips the learn step without asking (it installs none itself).
 */
export async function suggestionLine(cwd: string, contentRoot: string, edition: Edition): Promise<string | null> {
  try {
    const skills = (await detectWithSuggestions(cwd, contentRoot, edition.name)).suggestions.map((s) => s.skill);
    return skills.length === 0 ? null : `Suggested stack skills: ${skills.join(', ')} — add them with \`npx ${edition.name} skills add --suggested\`.`;
  } catch {
    return null;
  }
}

export interface LearnStepOptions {
  readonly cwd: string;
  readonly io: Io;
  readonly signal: AbortSignal;
  readonly pkg: PackageInfo;
  readonly agents: readonly AgentId[];
  readonly mode: LearnMode;
  /** Content tree to install skills from; default = the package root. */
  readonly contentRoot?: string;
}

/**
 * The tool part of a learn (0 tokens): code map, stack-skill suggestions (picked in a terminal, all otherwise) installed
 * like `skills add`, then the command to type in each agent. Never fails the install: an error is a warning.
 */
export async function runLearnStep(o: LearnStepOptions): Promise<void> {
  if (o.mode === 'skip') {
    o.io.stdout.write(`${skipLines(o.agents, o.pkg.edition).join('\n')}\n`);
    return;
  }
  const mode = o.mode;
  try {
    const map = await buildMap({ cwd: o.cwd, name: o.pkg.edition.name });
    o.io.stdout.write(`  code map: ${plural(map.map.files.length, 'file')} → .maestrokit/knowledge/code-map/\n`);
    const found = await detectWithSuggestions(o.cwd, o.contentRoot ?? o.pkg.root, o.pkg.edition.name);
    const suggested = found.suggestions.map((s) => s.skill);
    let picked: string[] = suggested;
    if (suggested.length > 0 && isInteractive(o.io) && o.pkg.edition.learnCommand !== null) {
      const answer = await multiselect<string>({
        message: 'Install these stack skills?',
        options: suggested.map((s) => ({ value: s, label: s })),
        initialValues: suggested,
        required: false,
      });
      picked = isCancel(answer) ? [] : answer;
    }
    if (picked.length > 0) {
      await runUpdate({ cwd: o.cwd, io: o.io, signal: o.signal, pkg: o.pkg, force: false, addSkills: picked, silent: true, ...(o.contentRoot === undefined ? {} : { contentRoot: o.contentRoot }) });
      o.io.stdout.write(`  stack skills added: ${picked.join(', ')}\n`);
    } else {
      o.io.stdout.write('  no stack skills added\n');
    }
    const notice = uncoveredNotice(found.uncovered, o.pkg.edition, o.agents);
    if (notice !== null) o.io.stdout.write(`${notice.split('\n').map((l) => (l.startsWith('  ') ? l : `  ${l}`)).join('\n')}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    o.io.stderr.write(`${symbols.warning} learn step failed: ${message}\nRun ${o.pkg.edition.name} detect${o.pkg.edition.learnCommand === null ? '' : `, then type ${typedCommands(o.agents, mode, o.pkg.edition)}`}\n`);
    return;
  }
  for (const agent of o.agents) {
    const cmd = learnCommand(agent, mode, o.pkg.edition);
    if (cmd === null) continue;
    o.io.stdout.write(`Next: type \`${cmd}\`${o.agents.length > 1 ? ` in ${AGENT_LABEL[agent]}` : ''} to ${mode === 'deep' ? 'build the knowledge tree with module notes' : 'build the knowledge index'}.\n`);
  }
}
