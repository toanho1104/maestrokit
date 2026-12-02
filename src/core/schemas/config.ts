import { z } from 'zod';

/** `.maestrokit/config.yml`. */
export const ConfigSchema = z.strictObject({
  keepSpecs: z.number().int().min(0),
  language: z.union([z.literal('auto'), z.string().min(2)]),
  /** model for mk-tester: an alias (`sonnet`, `opus`, `haiku`, `fable`) or `inherit` (the session's model); absent = `inherit` */
  testerModel: z.string().min(1).optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

export const DEFAULT_CONFIG: Config = { keepSpecs: 0, language: 'auto', testerModel: 'inherit' };
