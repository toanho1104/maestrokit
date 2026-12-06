import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../helpers/run-cli.js';
import { exists, removeDir, writeText } from '../helpers/temp.js';
import { PASSING_SCRIPTS, setupVerifyProject } from '../helpers/verify-project.js';

// stack-free core — an invalid config.yml `commands:` stops `maestrokit verify` (AC4).

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

describe('maestrokit verify — invalid config.yml commands (CLI)', () => {
  it('AC4: non-string commands.test → exit 1, stderr names .maestrokit/config.yml and commands.test, no step runs', async () => {
    const p = await setupVerifyProject({ scripts: PASSING_SCRIPTS });
    cleanup.push(p.root);
    await writeText(path.join(p.dir, '.maestrokit', 'config.yml'), 'keepSpecs: 0\nlanguage: auto\ncommands:\n  test: 42\n');
    const r = await runCli(['verify'], { cwd: p.dir });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('.maestrokit/config.yml');
    expect(r.stderr).toContain('commands.test');
    expect(await exists(path.join(p.dir, 'steps.log')), await readFile(path.join(p.dir, 'steps.log'), 'utf8').catch(() => '')).toBe(false);
  });
});
