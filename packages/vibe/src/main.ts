import { main as run } from '@maestrokit/core/main.js';
import type { Io } from '@maestrokit/core/lib/output.js';
import { vibe } from './edition.js';

/** The `maestrokit-vibe` CLI: the shared program with this edition. */
export const main = (argv: readonly string[], io: Io, signal: AbortSignal): Promise<number> =>
  run(vibe, import.meta.url, argv, io, signal);
