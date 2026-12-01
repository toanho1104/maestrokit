import { Command, CommanderError } from 'commander';
import { runInit } from './commands/init.js';
import { runUninstall } from './commands/uninstall.js';
import { runUpdate } from './commands/update.js';
import { checkStructureCommand } from './commands/check-structure.js';
import { mapCommand } from './commands/map.js';
import { staleCommand } from './commands/stale.js';
import { whereCommand } from './commands/where.js';
import { verifyCommand } from './commands/verify.js';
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
    program
      .command('init')
      .description('install maestrokit into the current folder')
      .action(async () => {
        await runInit({ cwd: io.cwd, io, signal, pkg: packageInfo });
      });
    let exitCode = EXIT_OK;
    /** update / uninstall: Ctrl-C rolls back and exits 130 (spec update-uninstall BR9); other errors go to reportError. */
    const interruptible = async (run: () => Promise<unknown>): Promise<number> => {
      try {
        await run();
        return EXIT_OK;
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
        exitCode = await interruptible(() => runUpdate({ cwd: io.cwd, io, signal, pkg: packageInfo, force: opts.force === true }));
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
      .description('run the project\'s typecheck, lint and test scripts; print a compact result')
      .option('--save-baseline', 'record the current failures; later runs fail only on new ones')
      .option('--json', 'print one JSON object')
      .action(async (opts: { json?: boolean; saveBaseline?: boolean }) => {
        exitCode = await verifyCommand({ cwd: io.cwd, io, signal, json: opts.json === true, saveBaseline: opts.saveBaseline === true });
      });
    program
      .command('stale')
      .description('list knowledge notes whose source files changed, went missing or have new neighbours')
      .option('--knowledge <dir>', 'knowledge folder', '.maestrokit/knowledge')
      .option('--json', 'print one JSON object')
      .action(async (opts: { knowledge: string; json?: boolean }) => {
        exitCode = await staleCommand({ cwd: io.cwd, io, knowledge: opts.knowledge, json: opts.json === true });
      });
    program
      .command('map')
      .description('refresh the code map (exports and imports of every source file)')
      .option('--knowledge <dir>', 'knowledge folder', '.maestrokit/knowledge')
      .option('--json', 'print one JSON object')
      .action(async (opts: { knowledge: string; json?: boolean }) => {
        exitCode = await mapCommand({ cwd: io.cwd, io, knowledge: opts.knowledge, json: opts.json === true });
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
      .command('check-structure')
      .description('check that new files sit in a folder of structure.md')
      .argument('[files...]', 'files to check (default: new files in git)')
      .option('--knowledge <dir>', 'knowledge folder', '.maestrokit/knowledge')
      .option('--json', 'print one JSON object')
      .action(async (files: string[], opts: { knowledge: string; json?: boolean }) => {
        exitCode = await checkStructureCommand({ cwd: io.cwd, io, files, knowledge: opts.knowledge, json: opts.json === true });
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
