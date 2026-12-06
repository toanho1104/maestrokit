import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import type { z } from 'zod';
import { MaestroError } from './errors.js';
import { ConfigSchema, DEFAULT_CONFIG, type Config } from './schemas/config.js';

const CONFIG_REL = '.maestrokit/config.yml';
const HINT = 'Fix .maestrokit/config.yml, then run the command again.';

function issueText(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return 'invalid';
  const where = issue.path.map(String).join('.');
  return where === '' ? issue.message : `${where} — ${issue.message}`;
}

/** `.maestrokit/config.yml` of the project in `dir`; a missing file gives the defaults. Invalid YAML or schema → `INVALID_CONFIG`. */
export async function readConfig(dir: string): Promise<Config> {
  let text: string;
  try {
    text = await readFile(path.join(dir, '.maestrokit', 'config.yml'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...DEFAULT_CONFIG };
    throw new MaestroError('INVALID_CONFIG', `${CONFIG_REL} cannot be read`, { hint: HINT, cause: error });
  }
  let data: unknown;
  try {
    data = parse(text);
  } catch (error) {
    throw new MaestroError('INVALID_CONFIG', `${CONFIG_REL} is not valid YAML`, { hint: HINT, cause: error });
  }
  // keys left out take their defaults; a non-mapping is reported by the schema
  const isMapping = typeof data === 'object' && data !== null && !Array.isArray(data);
  const parsed = ConfigSchema.safeParse(data == null ? DEFAULT_CONFIG : isMapping ? { ...DEFAULT_CONFIG, ...data } : data);
  if (!parsed.success) {
    throw new MaestroError('INVALID_CONFIG', `${CONFIG_REL} is not valid: ${issueText(parsed.error)}`, { hint: HINT, cause: parsed.error });
  }
  return parsed.data;
}
