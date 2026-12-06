import { Command, CommanderError } from 'commander';
import { assertGitRepo, chooseAgents, runInit } from './commands/init.js';
import { LEARN_FLAG_ERROR, parseLearnFlag, type LearnMode } from './commands/learn-step.js';
import { runUninstall } from './commands/uninstall.js';
import { runUpdate } from './commands/update.js';
import { checkStructureCommand } from './commands/check-structure.js';
import { detectCommand } from './commands/detect.js';
import { runSkillsAdd } from './commands/skills.js';
import { mapCommand } from './commands/map.js';
import { staleCommand } from './commands/stale.js';
import { whereCommand } from './commands/where.js';
import { verifyCommand } from './commands/verify.js';
import { parseAgentFlag, type AgentId } from './core/agents.js';
import { MaestroError } from './core/errors.js';
import { loadPackageInfo } from './core/package.js';
import type { PackageInfo } from './core/package.js';
import { symbols } from './lib/output.js';
import type { Io } from './lib/output.js';

/** Exit codes (CX-10): 0 ok, 1 operational failure or bug, 2 usage error. */
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;
const EXIT_INTERRUPTED = 130;

const SUCCESS_CODES: ReadonlySet<string> = new Set(['commander.helpDisplayed', 'commander.version']);

function createProgram(io: Io, packageInfo: PackageInfo): Command {
  return new Command('maestrokit')
    .description('Structured multi-agent workflow for AI coding agents')
    .version(packageInfo.version, '-v, --version', 'print the maestrokit version')
    .helpOption('-h, --help', 'show help')
    .helpCommand(false)
    .exitOverride()
    .showHelpAfterError('See maestrokit --help')
    .configureOutput({
      writeOut: (text) => io.stdout.write(text),
      writeErr: (text) => io.stderr.write(text),
    });
}

/**
 * Prints `error` for a person and returns the exit code. Commander has already printed its own
 * usage messages through `configureOutput`, so those only map to a code.
 */
export function reportError(error: unknown, io: Io, bugsUrl: string | null): number {
  if (error instanceof CommanderError) {
    return SUCCESS_CODES.has(error.code) ? EXIT_OK : EXIT_USAGE;
  }
  if (error instanceof MaestroError) {
    const lines = [`${symbols.error} ${error.message}`, ...error.paths.map((p) => `  ${p}`)];
    if (error.hint !== undefined) lines.push(`  ${error.hint}`);
    io.stderr.write(`${lines.join('\n')}\n`);
    return error.exitCode;
  }
  const detail = error instanceof Error ? (error.stack ?? String(error)) : String(error);
  const where = bugsUrl === null ? '' : ` at ${bugsUrl}`;
  io.stderr.write(`${detail}\n\nThis is a bug in maestrokit. Please report it${where}.\n`);
  return EXIT_FAILURE;
}

/** The whole CLI. Returns the exit code; only cli.ts touches `process` (NT-13). */
export async function main(argv: readonly string[], io: Io, signal: AbortSignal): Promise<number> {
  let bugsUrl: string | null = null;
  try {
    const packageInfo = await loadPackageInfo(import.meta.url);
    bugsUrl = packageInfo.bugsUrl;
    const program = createProgram(io, packageInfo);
    let exitCode = EXIT_OK;
    program
      .command('init')
      .description('install maestrokit into the current folder')
      .option('--agent <name>', 'claude, codex, antigravity or cursor (the last three experimental), or both = claude,codex; comma-separated for several (default: ask in a terminal, else claude)')
      .option('--learn <mode>', 'after the install: deep, shallow or skip (default: ask in a terminal, else skip)')
      .action(async (opts: { agent?: string; learn?: string }) => {
        let learn: LearnMode | undefined;
        if (opts.learn !== undefined) {
          const parsed = parseLearnFlag(opts.learn);
          if (parsed === null) {
            io.stderr.write(`${symbols.error} ${LEARN_FLAG_ERROR}\nSee maestrokit --help\n`);
            exitCode = EXIT_USAGE;
            return;
          }
          learn = parsed;
        }
        let agents: AgentId[];
        if (opts.agent === undefined) {
          await assertGitRepo(io.cwd); // before the agent prompt
          agents = await chooseAgents(io);
        } else {
          const parsed = parseAgentFlag(opts.agent);
          if ('error' in parsed) {
            io.stderr.write(`${symbols.error} ${parsed.error}\nSee maestrokit --help\n`);
            exitCode = EXIT_USAGE;
            return;
          }
          agents = parsed.agents;
        }
        await runInit({ cwd: io.cwd, io, signal, pkg: packageInfo, agents, ...(learn === undefined ? {} : { learn }) });
      });
    /** update / uninstall: Ctrl-C rolls back and exits 130; other errors go to reportError. */
    const interruptible = async (run: () => Promise<unknown>): Promise<number> => {
      try {
        const result = await run();
        return typeof result === 'number' ? result : EXIT_OK;
      } catch (error) {
        if (error instanceof MaestroError && error.code === 'INTERRUPTED') {
          reportError(error, io, bugsUrl);
          return EXIT_INTERRUPTED;
        }
        throw error;
      }
    };
    program
      .command('update')
      .description('move an installed project to this version of maestrokit (files you changed are kept)')
      .option('--force', 'also replace files you changed and files maestrokit did not install')
      .action(async (opts: { force?: boolean }) => {
        exitCode = await interruptible(() =>
          runUpdate({ cwd: io.cwd, io, signal, pkg: packageInfo, force: opts.force === true }),
        );
      });
    program
      .command('uninstall')
      .description('remove everything maestrokit installed, including .maestrokit/ (knowledge tree, specs)')
      .option('--yes', 'do not ask for confirmation (required when not in a terminal)')
      .action(async (opts: { yes?: boolean }) => {
        exitCode = await interruptible(() => runUninstall({ cwd: io.cwd, io, signal, yes: opts.yes === true }));
      });
    program
      .command('verify')
      .description("run the project's typecheck, lint and test scripts; print a compact result")
      .option('--save-baseline', 'record the current failures; later runs fail only on new ones')
      .option('--json', 'print one JSON object')
      .action(async (opts: { json?: boolean; saveBaseline?: boolean }) => {
        exitCode = await verifyCommand({
          cwd: io.cwd,
          io,
          signal,
          json: opts.json === true,
          saveBaseline: opts.saveBaseline === true,
        });
      });
    program
      .command('stale')
      .description('list knowledge notes whose source files changed, went missing or have new neighbours')
      .argument('[modules...]', 'only these module notes (default: all)')
      .option('--knowledge <dir>', 'knowledge folder', '.maestrokit/knowledge')
      .option('--json', 'print one JSON object')
      .action(async (modules: string[], opts: { knowledge: string; json?: boolean }) => {
        exitCode = await staleCommand({
          cwd: io.cwd,
          io,
          knowledge: opts.knowledge,
          json: opts.json === true,
          modules,
        });
      });
    program
      .command('map')
      .description('refresh the code map (exports and imports of every source file)')
      .option('--knowledge <dir>', 'knowledge folder', '.maestrokit/knowledge')
      .option('--top <n>', 'also list the n most-imported files')
      .option('--json', 'print one JSON object')
      .action(async (opts: { knowledge: string; json?: boolean; top?: string }) => {
        exitCode = await mapCommand({
          cwd: io.cwd,
          io,
          knowledge: opts.knowledge,
          json: opts.json === true,
          ...(opts.top === undefined ? {} : { top: opts.top }),
        });
      });
    program
      .command('where')
      .description('show where a name is exported and which files import it')
      .argument('<name>', 'exported name, e.g. useAuth')
      .option('--knowledge <dir>', 'knowledge folder', '.maestrokit/knowledge')
      .option('--json', 'print one JSON object')
      .action(async (name: string, opts: { knowledge: string; json?: boolean }) => {
        exitCode = await whereCommand({ cwd: io.cwd, io, name, knowledge: opts.knowledge, json: opts.json === true });
      });
    program
      .command('detect')
      .description('list the languages and manifests of the project and suggest stack skills (needs git)')
      .option('--json', 'print one JSON object')
      .action(async (opts: { json?: boolean }) => {
        exitCode = await detectCommand({ cwd: io.cwd, io, json: opts.json === true, contentRoot: packageInfo.root });
      });
    program
      .command('skills')
      .description('manage stack skills')
      .command('add')
      .description('install stack skills into this project (names, or --suggested for what detect suggests)')
      .argument('[names...]', 'stack skill names, e.g. rn-core')
      .option('--suggested', 'add every skill maestrokit detect suggests')
      .action(async (names: string[], opts: { suggested?: boolean }) => {
        exitCode = await interruptible(() =>
          runSkillsAdd({ cwd: io.cwd, io, signal, pkg: packageInfo, names, suggested: opts.suggested === true }),
        );
      });
    program
      .command('check-structure')
      .description('check that new files sit in a folder of structure.md')
      .argument('[files...]', 'files to check (default: new files in git)')
      .option('--knowledge <dir>', 'knowledge folder', '.maestrokit/knowledge')
      .option('--json', 'print one JSON object')
      .action(async (files: string[], opts: { knowledge: string; json?: boolean }) => {
        exitCode = await checkStructureCommand({
          cwd: io.cwd,
          io,
          files,
          knowledge: opts.knowledge,
          json: opts.json === true,
        });
      });
    if (argv.length === 0) {
      program.outputHelp({ error: true });
      return EXIT_USAGE;
    }
    await program.parseAsync(argv, { from: 'user' });
    return exitCode;
  } catch (error) {
    return reportError(error, io, bugsUrl);
  }
}
