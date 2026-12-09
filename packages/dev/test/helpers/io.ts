import { PassThrough } from 'node:stream';
import type { Io } from '@maestrokit/core/lib/output.js';

export interface TestIo {
  readonly io: Io;
  stdout(): string;
  stderr(): string;
  /** stdout + stderr, for text whose stream the requirements do not pin. */
  all(): string;
}

function capture(isTTY: boolean): { stream: PassThrough & { isTTY?: boolean }; text: () => string } {
  const stream = Object.assign(new PassThrough(), { isTTY }) as PassThrough & { isTTY?: boolean };
  const chunks: Buffer[] = [];
  stream.on('data', (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)));
  return { stream, text: () => Buffer.concat(chunks).toString('utf8') };
}

export function createTestIo(
  cwd: string,
  options: { stdoutTTY?: boolean; stderrTTY?: boolean; stdinTTY?: boolean; env?: Record<string, string | undefined> } = {},
): TestIo {
  const out = capture(options.stdoutTTY ?? false);
  const err = capture(options.stderrTTY ?? false);
  const stdin = Object.assign(new PassThrough(), { isTTY: options.stdinTTY ?? false });
  const io: Io = { stdout: out.stream, stderr: err.stream, stdin, env: { NO_COLOR: '1', ...options.env }, cwd };
  return { io, stdout: out.text, stderr: err.text, all: () => `${out.text()}\n${err.text()}` };
}
