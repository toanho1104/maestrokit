import { main as run } from '@maestrokit/core/main.js';
import type { Io } from '@maestrokit/core/lib/output.js';
import { maestrokit } from './edition.js';

/** The `maestrokit` CLI: the shared program with this edition. */
export const main = (argv: readonly string[], io: Io, signal: AbortSignal): Promise<number> =>
  run(maestrokit, import.meta.url, argv, io, signal);
