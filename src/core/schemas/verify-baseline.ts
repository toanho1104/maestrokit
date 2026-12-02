import { z } from 'zod';

/** `.maestrokit/verify-baseline.json`: the failures that existed before a flow changed code. */
export const BaselineStepSchema = z.strictObject({
  failed: z.boolean(),
  /** false when the step failed but its output matched no known format */
  parsed: z.boolean(),
  /** `failureKey` of every failure; repeated keys mean repeated failures */
  keys: z.array(z.string()),
  /** exit code of the step when saved; absent in older baseline files */
  exitCode: z.number().int().nullable().optional(),
  /** normalized error lines no parser rule read; absent in older baseline files (then not compared) */
  unread: z.array(z.string()).optional(),
});

export const BaselineSchema = z.strictObject({
  version: z.literal(1),
  /** HEAD sha when saved on a clean tree, else null; absent in older baseline files */
  commit: z.string().nullable().optional(),
  steps: z.strictObject({
    typecheck: BaselineStepSchema.optional(),
    lint: BaselineStepSchema.optional(),
    test: BaselineStepSchema.optional(),
  }),
});

export type BaselineStep = z.infer<typeof BaselineStepSchema>;
export type Baseline = z.infer<typeof BaselineSchema>;
