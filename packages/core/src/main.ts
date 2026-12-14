import { Command, CommanderError } from 'commander';
import { assertGitRepo, chooseAgents, runInit } from './commands/init.js';
import { LEARN_FLAG_ERROR, parseLearnFlag, type LearnMode } from './commands/learn-step.js';
import { runUninstall } from './commands/uninstall.js';
import { runUpdate } from './commands/update.js';
import { versionMismatchLine } from './version-check.js';
import { checkStructureCommand } from './commands/check-structure.js';
import { detectCommand } from './commands/detect.js';
import { runSkillsAdd } from './commands/skills.js';
import { mapCommand } from './commands/map.js';
import { staleCommand } from './commands/stale.js';
import { lookupCommand } from './commands/lookup.js';
import { closeCheckCommand } from './commands/close-check.js';
import { logCommand } from './commands/log.js';
import { minutesCommand } from './commands/minutes.js';
import { whereCommand } from './commands/where.js';
import { verifyCommand } from './commands/verify.js';
import { parseAgentFlag, type AgentId } from './agents.js';
import { MaestroError } from './errors.js';
import type { Edition } from './edition.js';
import { loadPackageInfo } from './package.js';
import type { PackageInfo } from './package.js';
import { symbols } from './lib/output.js';
import type { Io } from './lib/output.js';

/** Exit codes (CX-10): 0 ok, 1 operational failure or bug, 2 usage error. */
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;
const EXIT_INTERRUPTED = 130;

const SUCCESS_CODES: ReadonlySet<string> = new Set(['commander.helpDisplayed', 'commander.version']);

function createProgram(io: Io, packageInfo: PackageInfo): Command {
  return new Command(packageInfo.edition.name)
    .description('Structured multi-agent workflow for AI coding agents')
    .version(packageInfo.version, '-v, --version', `print the ${packageInfo.edition.name} version`)
    .helpOption('-h, --help', 'show help')
    .helpCommand(false)
    .exitOverride()
    .showHelpAfterError(`See ${packageInfo.edition.name} --help`)
    .configureOutput({
      writeOut: (text) => io.stdout.write(text),
      writeErr: (text) => io.stderr.write(text),
    });
}

/**
 * Prints `error` for a person and returns the exit code. Commander has already printed its own
 * usage messages through `configureOutput`, so those only map to a code.
 */
export function reportError(error: unknown, io: Io, bugsUrl: string | null, editionName: string): number {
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
  io.stderr.write(`${detail}\n\nThis is a bug in ${editionName}. Please report it${where}.\n`);
  return EXIT_FAILURE;
}

/**
 * The whole CLI of an edition. `fromUrl` is the edition's own module URL (its package root is found from it).
 * Returns the exit code; only the edition's cli.ts touches `process` (NT-13).
 */
export async function main(edition: Edition, fromUrl: string | URL, argv: readonly string[], io: Io, signal: AbortSignal): Promise<number> {
  let bugsUrl: string | null = null;
  try {
    const packageInfo = await loadPackageInfo(fromUrl, edition);
    bugsUrl = packageInfo.bugsUrl;
    const program = createProgram(io, packageInfo);
    const { name } = packageInfo.edition;
    let exitCode = EXIT_OK;
    const multiAgent = edition.agents.length > 1;
    const initCommand = program.command('init').description(`install ${name} into the current folder`);
    if (multiAgent) {
      initCommand.option(
        '--agent <name>',
        edition.agents.includes('antigravity')
          ? 'claude, codex, antigravity or cursor (the last three experimental), or both = claude,codex; comma-separated for several (default: ask in a terminal, else claude)'
          : 'claude or codex (codex experimental), or both = claude,codex; comma-separated for several (default: ask in a terminal, else claude)',
      );
    }
    initCommand
      .option('--learn <mode>', 'after the install: deep, shallow or skip (default: ask in a terminal, else skip)')
      .action(async (opts: { agent?: string; learn?: string }) => {
        let learn: LearnMode | undefined;
        if (opts.learn !== undefined) {
          const parsed = parseLearnFlag(opts.learn);
          if (parsed === null) {
            io.stderr.write(`${symbols.error} ${LEARN_FLAG_ERROR}\nSee ${name} --help\n`);
            exitCode = EXIT_USAGE;
            return;
          }
          learn = parsed;
        }
        let agents: AgentId[];
        if (!multiAgent) {
          agents = [...edition.agents];
        } else if (opts.agent === undefined) {
          if (edition.gitInit !== true) await assertGitRepo(io.cwd, name); // before the agent prompt (a gitInit edition starts the repo in init)
          agents = await chooseAgents(io, packageInfo.edition);
        } else {
          const parsed = parseAgentFlag(opts.agent, packageInfo.edition);
          if ('error' in parsed) {
            io.stderr.write(`${symbols.error} ${parsed.error}\nSee ${name} --help\n`);
            exitCode = EXIT_USAGE;
            return;
          }
          agents = parsed.agents;
        }
        await runInit({ cwd: io.cwd, io, signal, pkg: packageInfo, agents, ...(learn === undefined ? {} : { learn }) });
      });
    /** Helpers a flow runs: one stderr line when another version runs than the project was set up with. */
    const warnVersion = async (): Promise<void> => {
      const line = await versionMismatchLine(io.cwd, packageInfo.version, name);
      if (line !== null) io.stderr.write(`${line}\n`);
    };
    /** update / uninstall: Ctrl-C rolls back and exits 130; other errors go to reportError. */
    const interruptible = async (run: () => Promise<unknown>): Promise<number> => {
      try {
        const result = await run();
        return typeof result === 'number' ? result : EXIT_OK;
      } catch (error) {
        if (error instanceof MaestroError && error.code === 'INTERRUPTED') {
          reportError(error, io, bugsUrl, edition.name);
          return EXIT_INTERRUPTED;
        }
        throw error;
      }
    };
    const updateCommand = program
      .command('update')
      .description(`move an installed project to this version of ${name} (files you changed are kept)`)
      .option('--force', `also replace files you changed and files ${name} did not install`);
    if (multiAgent) {
      updateCommand.option('--agent <agents>', 'change the installed agents (same values as init --agent); .maestrokit/ is kept');
    }
    updateCommand.action(async (opts: { force?: boolean; agent?: string }) => {
      let agents: AgentId[] | undefined;
      if (opts.agent !== undefined) {
        const parsed = parseAgentFlag(opts.agent, packageInfo.edition);
        if ('error' in parsed) {
          io.stderr.write(`${symbols.error} ${parsed.error}\nSee ${name} --help\n`);
          exitCode = EXIT_USAGE;
          return;
        }
        agents = parsed.agents;
      }
      exitCode = await interruptible(() =>
        runUpdate({
          cwd: io.cwd,
          io,
          signal,
          pkg: packageInfo,
          force: opts.force === true,
          ...(agents === undefined ? {} : { agents }),
        }),
      );
    });
    program
      .command('uninstall')
      .description(`remove everything ${name} installed, including .maestrokit/ (knowledge tree, specs)`)
      .option('--yes', 'do not ask for confirmation (required when not in a terminal)')
      .action(async (opts: { yes?: boolean }) => {
        exitCode = await interruptible(() => runUninstall({ cwd: io.cwd, io, signal, pkg: packageInfo, yes: opts.yes === true }));
      });
    program
      .command('verify')
      .description("run the project's typecheck, lint and test scripts; print a compact result")
      .option('--save-baseline', 'record the current failures; later runs fail only on new ones')
      .option('--json', 'print one JSON object')
      .action(async (opts: { json?: boolean; saveBaseline?: boolean }) => {
        await warnVersion();
        exitCode = await verifyCommand({
          cwd: io.cwd,
          io,
          pkg: packageInfo,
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
        await warnVersion();
        exitCode = await staleCommand({
          cwd: io.cwd,
          io,
          pkg: packageInfo,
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
        await warnVersion();
        exitCode = await mapCommand({
          cwd: io.cwd,
          io,
          pkg: packageInfo,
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
      .action(async (target: string, opts: { knowledge: string; json?: boolean }) => {
        await warnVersion();
        exitCode = await whereCommand({ cwd: io.cwd, io, pkg: packageInfo, name: target, knowledge: opts.knowledge, json: opts.json === true });
      });
    program
      .command('detect')
      .description('list the languages and manifests of the project and suggest stack skills (needs git)')
      .option('--json', 'print one JSON object')
      .action(async (opts: { json?: boolean }) => {
        exitCode = await detectCommand({ cwd: io.cwd, io, pkg: packageInfo, json: opts.json === true, contentRoot: packageInfo.root });
      });
    program
      .command('skills')
      .description('manage stack skills')
      .command('add')
      .description('install stack skills into this project (names, or --suggested for what detect suggests)')
      .argument('[names...]', 'stack skill names, e.g. rn-core')
      .option('--suggested', `add every skill ${name} detect suggests`)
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
        await warnVersion();
        exitCode = await checkStructureCommand({
          cwd: io.cwd,
          io,
          files,
          knowledge: opts.knowledge,
          json: opts.json === true,
        });
      });
    if (edition.flowTools) {
      program
        .command('lookup')
        .description('search the notes, plan, decisions and knowledge index for keywords (read-only)')
        .argument('[keywords...]', '2 to 6 keywords')
        .option('--json', 'print one JSON object')
        .action(async (words: string[], opts: { json?: boolean }) => {
          await warnVersion();
          exitCode = await lookupCommand({ cwd: io.cwd, io, words, json: opts.json === true });
        });
      program
        .command('close-check')
        .description('check an open part before closing it: knowledge, notes, plan and decisions (read-only; notes freshness uses file times)')
        .option('--part <folder>', 'the part folder under .maestrokit/specs/ (default: the only open one)')
        .action(async (opts: { part?: string }) => {
          await warnVersion();
          exitCode = await closeCheckCommand({ cwd: io.cwd, io, pkg: packageInfo, ...(opts.part === undefined ? {} : { part: opts.part }) });
        });
      program
        .command('log')
        .description('add a line with the current time under ## Log of the open part (or write a resume with --resumed)')
        .argument('[step...]', 'the step, then the result')
        .option('--resumed', 'record a resume after a break: Resumed: lines and a log line')
        .option('--spec <dir>', 'the part folder (default: the only open one)')
        .action(async (words: string[], opts: { resumed?: boolean; spec?: string }) => {
          await warnVersion();
          exitCode = await logCommand({ cwd: io.cwd, io, words, resumed: opts.resumed === true, ...(opts.spec === undefined ? {} : { spec: opts.spec }) });
        });
      program
        .command('minutes')
        .description('print the working minutes of the open part and how often it was interrupted (read-only)')
        .option('--spec <dir>', 'the part folder (default: the only open one)')
        .option('--json', 'print one JSON object')
        .action(async (opts: { spec?: string; json?: boolean }) => {
          await warnVersion();
          exitCode = await minutesCommand({ cwd: io.cwd, io, json: opts.json === true, ...(opts.spec === undefined ? {} : { spec: opts.spec }) });
        });
    }
    if (argv.length === 0) {
      program.outputHelp({ error: true });
      return EXIT_USAGE;
    }
    await program.parseAsync(argv, { from: 'user' });
    return exitCode;
  } catch (error) {
    return reportError(error, io, bugsUrl, edition.name);
  }
}
