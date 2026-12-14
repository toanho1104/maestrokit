import type { AgentId } from './agents.js';

/** What makes one edition of the toolkit different from another; the engine never holds a value of it. */
export interface Edition {
  /** npm package name = bin name, the name users run with `npx` */
  readonly name: string;
  /** the flow command init tells users to type, without its slash; null = a chat flow with no command to type */
  readonly startCommand: string | null;
  /** prefix of the learn commands (`<learnCommand>-<mode>`); null = init learns by itself (shallow map + stack skills, no question, no command) */
  readonly learnCommand: string | null;
  /** the coding agents this edition installs for */
  readonly agents: readonly AgentId[];
  /** registers `lookup`, `close-check`, `log` and `minutes` (the flow's 0-token tools over `.maestrokit/`) */
  readonly flowTools: boolean;
  /** init runs `git init` in a folder without git (one line says so) instead of refusing it; absent = off */
  readonly gitInit?: boolean;
  /** flows (by name) that start mk-tester, and flows that read the flow rules; other agents' flow blocks follow it. Absent = every flow gets the whole block */
  readonly flows?: { readonly tester: readonly string[]; readonly rules: readonly string[] };
}
