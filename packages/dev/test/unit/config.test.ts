import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readConfig } from '@maestrokit/core/config.js';
import { MaestroError } from '@maestrokit/core/errors.js';
import { makeTempDir, removeDir, writeText } from '../helpers/temp.js';

// stack-free core — config.yml `commands:` schema and reader (BR1, AC4).

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function projectWithConfig(text: string): Promise<string> {
  const dir = await makeTempDir('mk-config-');
  cleanup.push(dir);
  await writeText(path.join(dir, '.maestrokit', 'config.yml'), text);
  return dir;
}
const OLD = 'keepSpecs: 0\nlanguage: auto\ntesterModel: inherit\n';

async function readError(dir: string): Promise<MaestroError> {
  try {
    await readConfig(dir);
  } catch (error) {
    if (error instanceof MaestroError) return error;
    throw error;
  }
  throw new Error('expected readConfig to reject, but it resolved');
}

describe('readConfig — invalid commands (AC4)', () => {
  it.each([
    ['not a mapping', `${OLD}commands:\n  - go test ./...\n`, 'commands'],
    ['a non-string value', `${OLD}commands:\n  test: 42\n`, 'commands.test'],
    ['a mapping without skip', `${OLD}commands:\n  lint:\n    run: golangci-lint run\n`, 'commands.lint'],
    ['a {files} placeholder in a whole-project step', `${OLD}commands:\n  typecheck: "tsc {files}"\n`, 'commands.typecheck'],
  ])('AC4: %s → INVALID_CONFIG naming .maestrokit/config.yml and the key', async (_case, text, key) => {
    const err = await readError(await projectWithConfig(text));
    expect(err.code).toBe('INVALID_CONFIG');
    expect(err.exitCode).toBe(1);
    expect(err.message).toContain('.maestrokit/config.yml');
    expect(err.message).toContain(key);
  });

  it('AC4: a YAML syntax error → INVALID_CONFIG naming .maestrokit/config.yml', async () => {
    const err = await readError(await projectWithConfig(`${OLD}commands: { test: "go test\n`));
    expect(err.code).toBe('INVALID_CONFIG');
    expect(err.message).toContain('.maestrokit/config.yml');
  });
});
