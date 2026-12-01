import { z } from 'zod';

/** `.maestrokit/config.yml` (BR5). */
export const ConfigSchema = z.strictObject({
  keepSpecs: z.number().int().min(0),
  language: z.union([z.literal('auto'), z.string().min(2)]),
});

export type Config = z.infer<typeof ConfigSchema>;

export const DEFAULT_CONFIG: Config = { keepSpecs: 0, language: 'auto' };
