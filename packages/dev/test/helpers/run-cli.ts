import { existsSync } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';
import { REPO_ROOT } from './temp.js';

/** The built binary. CLI tests spawn it; run `npm run build` first. */
export const CLI_PATH = path.join(REPO_ROOT, 'dist', 'cli.js');

export interface CliResult {
  readonly exitCode: number | undefined;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export interface RunCliOptions {
  readonly cwd: string;
  /** Overrides on top of the parent env + NO_COLOR=1, CI=1. `undefined` removes a variable. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Keep stdin an open pipe that never sends data (a non-TTY stdin that would hang a prompt). */
  readonly openStdin?: boolean;
  readonly timeoutMs?: number;
  /** Replace the whole environment instead of extending the parent's (used for PATH tests). */
  readonly bareEnv?: boolean;
}

export async function runCli(args: readonly string[], options: RunCliOptions): Promise<CliResult> {
  if (!existsSync(CLI_PATH)) {
    throw new Error(`${CLI_PATH} not found: run "npm run build" before the CLI tests`);
  }
  const base: Record<string, string | undefined> = options.bareEnv ? {} : { ...process.env };
  const merged: Record<string, string | undefined> = { ...base, NO_COLOR: '1', CI: '1', ...options.env };
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(merged)) if (value !== undefined) env[key] = value;

  const result = await execa(process.execPath, [CLI_PATH, ...args], {
    cwd: options.cwd,
    env,
    extendEnv: false,
    reject: false,
    stdin: options.openStdin ? 'pipe' : 'ignore',
    timeout: options.timeoutMs ?? 30_000,
  });
  return {
    exitCode: result.exitCode,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
    timedOut: Boolean(result.timedOut),
  };
}

/** An ANSI escape sequence start: ESC (0x1b) followed by '['. Built from the char code to keep control characters out of the source. */
export const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(0x1b)}\\[`);
