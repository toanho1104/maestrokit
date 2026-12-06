import { z } from 'zod';

/** A step's command, or `{ skip: <reason> }` when another step covers it or it is not used. */
const SkipSchema = z.strictObject({ skip: z.string().min(1) });
const StepCommandSchema = z.union([z.string().min(1), SkipSchema], { error: 'expected a string or { skip }' });
/** A whole-project step: verify runs it as is, so it cannot take `{files}`. */
const WholeStepSchema = StepCommandSchema.refine(
  (v) => typeof v !== 'string' || !v.includes('{files}'),
  'runs on the whole project — {files} is not allowed',
);

/** `.maestrokit/config.yml` `commands:` — the project's commands, read by `verify` and the allowed-command rules. */
export const CommandsSchema = z.strictObject({
  typecheck: WholeStepSchema.optional(),
  lint: WholeStepSchema.optional(),
  test: WholeStepSchema.optional(),
  /** `{files}` = the changed files */
  test_related: StepCommandSchema.optional(),
  format: StepCommandSchema.optional(),
  /** `{pkg}` = the package to add */
  install: StepCommandSchema.optional(),
  install_dev: StepCommandSchema.optional(),
});

export type Commands = z.infer<typeof CommandsSchema>;
export type CommandName = keyof Commands;
export type StepCommand = string | { skip: string };

/** `.maestrokit/config.yml`. */
export const ConfigSchema = z.strictObject({
  keepSpecs: z.number().int().min(0),
  language: z.union([z.literal('auto'), z.string().min(2)]),
  /** model for mk-tester: an alias (`sonnet`, `opus`, `haiku`, `fable`) or `inherit` (the session's model); absent = `inherit` */
  testerModel: z.string().min(1).optional(),
  commands: CommandsSchema.optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

export const DEFAULT_CONFIG: Config = { keepSpecs: 0, language: 'auto', testerModel: 'inherit' };
