import { z } from 'zod';

/** `.maestrokit/install.json`: written by init; the only file with a timestamp (BR5, BR11). */
export const InstallRecordSchema = z.strictObject({
  recordVersion: z.literal(1),
  packageVersion: z.string(),
  installedAt: z.iso.datetime(),
  stack: z.strictObject({ id: z.string(), variant: z.string() }).nullable(),
  /** Every installed file except install.json, project-relative POSIX, sorted. */
  files: z.array(z.strictObject({ path: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })),
  /** The lines inside the exclude block; null without git. */
  excludeEntries: z.array(z.string()).nullable(),
  /** Command rules init added to `.claude/settings.local.json`; null when the file was invalid (spec init-allowlist BR5). */
  settings: z
    .strictObject({ path: z.string(), created: z.boolean(), added: z.array(z.string()) })
    .nullable()
    .optional(),
});

export type InstallRecord = z.infer<typeof InstallRecordSchema>;
