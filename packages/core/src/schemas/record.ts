import { z } from 'zod';

/** `.maestrokit/install.json`: written by init; the only file with a timestamp. */
export const InstallRecordSchema = z.strictObject({
  recordVersion: z.literal(1),
  packageVersion: z.string(),
  installedAt: z.iso.datetime(),
  stack: z.strictObject({ id: z.string(), variant: z.string() }).nullable(),
  /** Every installed file except install.json, project-relative POSIX, sorted. */
  files: z.array(z.strictObject({ path: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })),
  /** The lines inside the exclude block; null without git. */
  excludeEntries: z.array(z.string()).nullable(),
  /** Command rules init added to `.claude/settings.local.json`; null when the file was invalid. */
  settings: z
    .strictObject({ path: z.string(), created: z.boolean(), added: z.array(z.string()) })
    .nullable()
    .optional(),
  /** Agents installed for; missing (records from before Codex support) = Claude Code only. */
  agents: z.array(z.enum(['claude', 'codex', 'antigravity', 'cursor'])).optional(),
  /** The AGENTS.md that holds the maestrokit block (Codex); `created` when init made the file. */
  agentsMd: z.strictObject({ path: z.string(), created: z.boolean() }).nullable().optional(),
  /** The `.codex/hooks.json` that holds our guard hooks (flow editions with Codex); `created` when init made the file. */
  codexHooks: z.strictObject({ path: z.string(), created: z.boolean() }).nullable().optional(),
  /** Stack skills added with `skills add`, sorted; missing = none. */
  skills: z.array(z.string()).optional(),
});

export type InstallRecord = z.infer<typeof InstallRecordSchema>;
