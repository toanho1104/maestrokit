import { isCancel, multiselect, select } from '@clack/prompts';
import { AGENT_LABEL, type AgentId } from '../core/agents.js';
import { buildMap } from '../core/code-map.js';
import { plural } from '../core/install-set.js';
import type { PackageInfo } from '../core/package.js';
import { isInteractive, symbols, type Io } from '../lib/output.js';
import { detectWithSuggestions } from './detect.js';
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
export async function chooseLearn(io: Io, sourceFiles: number): Promise<LearnMode> {
  if (!isInteractive(io)) return 'skip';
  const answer = await select<LearnMode>({
    message: 'Learn this project now?',
    options: [
      { value: 'deep', label: 'Deep learn', hint: 'code map + stack skills now, then /mk-learn-deep writes a note per module you pick' },
      { value: 'shallow', label: 'Shallow learn', hint: 'code map + stack skills now, then /mk-learn-shallow writes the index, structure and commands' },
      { value: 'skip', label: 'Skip', hint: 'nothing more now; run maestrokit detect and /mk-learn-shallow later' },
    ],
    initialValue: sourceFiles >= LEARN_DEFAULT_MIN_FILES ? 'shallow' : 'skip',
  });
  return isCancel(answer) ? 'skip' : answer;
}

/** The learn command as typed in each agent. */
function learnCommand(agent: AgentId, mode: Exclude<LearnMode, 'skip'>): string {
  return `${agent === 'codex' ? '$' : '/'}mk-learn-${mode}`;
}

/** Each distinct learn command once (`/` agents share one); labels only when the agents type different commands. */
function typedCommands(agents: readonly AgentId[], mode: Exclude<LearnMode, 'skip'>): string {
  const byCommand = new Map<string, string[]>();
  for (const a of agents) {
    const cmd = learnCommand(a, mode);
    byCommand.set(cmd, [...(byCommand.get(cmd) ?? []), AGENT_LABEL[a]]);
  }
  const several = byCommand.size > 1;
  return [...byCommand].map(([cmd, labels]) => `\`${cmd}\`${several ? ` (${labels.join(', ')})` : ''}`).join(' or ');
}

/** Lines printed after a skipped learn step. */
function skipLines(agents: readonly AgentId[]): string[] {
  return ['Later: `npx maestrokit detect` suggests stack skills for this project,', `then type ${typedCommands(agents, 'shallow')} to build the knowledge tree.`];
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
    o.io.stdout.write(`${skipLines(o.agents).join('\n')}\n`);
    return;
  }
  const mode = o.mode;
  try {
    const map = await buildMap({ cwd: o.cwd });
    o.io.stdout.write(`  code map: ${plural(map.map.files.length, 'file')} → .maestrokit/knowledge/code-map/\n`);
    const suggested = (await detectWithSuggestions(o.cwd, o.contentRoot ?? o.pkg.root)).suggestions.map((s) => s.skill);
    let picked: string[] = suggested;
    if (suggested.length > 0 && isInteractive(o.io)) {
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
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    o.io.stderr.write(`${symbols.warning} learn step failed: ${message}\nRun maestrokit detect, then type ${typedCommands(o.agents, mode)}\n`);
    return;
  }
  for (const agent of o.agents) {
    o.io.stdout.write(`Next: type \`${learnCommand(agent, mode)}\`${o.agents.length > 1 ? ` in ${AGENT_LABEL[agent]}` : ''} to ${mode === 'deep' ? 'build the knowledge tree with module notes' : 'build the knowledge index'}.\n`);
  }
}
