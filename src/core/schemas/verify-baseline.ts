import { z } from 'zod';

/** `.maestrokit/verify-baseline.json`: the failures that existed before a flow changed code (spec 2026-11-30-verify-baseline). */
export const BaselineStepSchema = z.strictObject({
  failed: z.boolean(),
  /** false when the step failed but its output matched no known format (BR6) */
  parsed: z.boolean(),
  /** `failureKey` of every failure; repeated keys mean repeated failures (BR3) */
  keys: z.array(z.string()),
  /** exit code of the step when saved; absent in files from before spec mvp-cleanup (BR8) */
  exitCode: z.number().int().nullable().optional(),
});

export const BaselineSchema = z.strictObject({
  version: z.literal(1),
  steps: z.strictObject({
    typecheck: BaselineStepSchema.optional(),
    lint: BaselineStepSchema.optional(),
    test: BaselineStepSchema.optional(),
  }),
});

export type BaselineStep = z.infer<typeof BaselineStepSchema>;
export type Baseline = z.infer<typeof BaselineSchema>;
