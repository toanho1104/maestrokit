#!/usr/bin/env node
// Keep this file free of any other static import and of modern syntax: it must run on old Node.js
// versions long enough to print the version message. Everything else loads from ./main.js.
import { nodeVersionError } from '@maestrokit/core/node-guard.js';
import { maestrokit } from './edition.js';

const problem = nodeVersionError(process.versions.node, maestrokit.name);
if (problem !== null) {
  process.stderr.write(`${problem}\n`);
  process.exitCode = 1;
} else {
  const controller = new AbortController();
  let interrupts = 0;
  process.on('SIGINT', () => {
    interrupts += 1;
    // First Ctrl-C lets the running command roll back; a second one means "stop now".
    if (interrupts === 1) controller.abort();
    else process.exit(1);
  });
  const io = {
    stdout: process.stdout,
    stderr: process.stderr,
    // Lazy: touching process.stdin opens a handle, which only commands that prompt need.
    get stdin() {
      return process.stdin;
    },
    env: process.env,
    cwd: process.cwd(),
  };
  void import('./main.js').then(
    async ({ main }) => {
      process.exitCode = await main(process.argv.slice(2), io, controller.signal);
    },
    (error: unknown) => {
      process.stderr.write(
        `${maestrokit.name} could not start: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
      );
      process.exitCode = 1;
    },
  );
}
