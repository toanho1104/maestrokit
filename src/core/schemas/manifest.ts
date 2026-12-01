import { z } from 'zod';

/** The user's package.json, only the fields init reads (BOM stripped before JSON.parse). */
export const ProjectManifestSchema = z.looseObject({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});

export type ProjectManifest = z.infer<typeof ProjectManifestSchema>;
