import { z } from 'zod';

/** The part of `tech/frameworks/<fw>/stack.yaml` the CLI reads; agents read the rest. */
export const StackProfileSchema = z.looseObject({
  id: z.string(),
  detect: z.union([
    z.object({ manifest: z.literal('package.json'), dependency: z.string() }),
    z.object({ manifest: z.literal('pubspec.yaml'), sdk: z.enum(['flutter', 'dart']) }),
  ]),
  // Key order is the YAML order, which is the "first match wins" order of variant detection.
  variants: z.record(
    z.string(),
    z.looseObject({
      detect: z.union([
        z.object({ dependency: z.string() }),
        z.object({ flutter_plugin: z.literal(true) }),
        z.object({ otherwise: z.literal(true) }),
      ]),
      extra_core_skills: z.array(z.string()).default([]),
      task_skills: z.array(z.string()).default([]),
      allow_commands: z.array(z.string()).default([]),
    }),
  ),
  core_skills: z.array(z.string()),
  /** command prefixes init allows in `.claude/settings.local.json` (spec init-allowlist BR2) */
  allow_commands: z.array(z.string()).default([]),
  library_ecosystem: z.enum(['npm', 'pub']),
});

export type StackProfile = z.infer<typeof StackProfileSchema>;
