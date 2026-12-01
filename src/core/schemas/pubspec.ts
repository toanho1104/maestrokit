import { z } from 'zod';

/** The user's pubspec.yaml, only the fields init reads (spec 2026-12-01-flutter-init, P2). */
export const PubspecSchema = z.looseObject({
  name: z.unknown().optional(),
  // a list or string is valid YAML but no Flutter app → dropped, read as pure Dart (step 5 F1)
  dependencies: z.record(z.string(), z.unknown()).nullable().optional().catch(undefined),
  flutter: z.unknown().optional(),
});

export type Pubspec = z.infer<typeof PubspecSchema>;
