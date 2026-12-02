import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { gitCommitAll, gitInit } from '../helpers/git.js';
import { CLI_PATH } from '../helpers/run-cli.js';
import { exists, removeDir } from '../helpers/temp.js';
import { PASSING_SCRIPTS, setupVerifyProject, type VerifyProject } from '../helpers/verify-project.js';

// script-fixes AC9 (regression): Ctrl-C during the first step → exit 130, later steps never run.
// POSIX only: Windows has no SIGINT to send to a process group (TV-08); test/integration/verify.test.ts covers the logic everywhere.
const HANG_JS = `const fs = require('node:fs');
fs.appendFileSync('steps.log', process.argv[2] + ' CI=' + process.env.CI + '\\n');
const until = Date.now() + 10000;
const t = setInterval(() => { if (fs.existsSync('release') || Date.now() > until) { clearInterval(t); process.exit(0); } }, 25);
`;
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<VerifyProject> {
  const p = await setupVerifyProject({ scripts: { ...PASSING_SCRIPTS, typecheck: 'node hang.js typecheck' } });
  cleanup.push(p.root);
  await writeFile(path.join(p.dir, 'hang.js'), HANG_JS);
  return p;
}

/** Starts `maestrokit <args>`, waits for typecheck to start, sends SIGINT (to the group when `group`), then releases the script. */
async function interrupt(p: VerifyProject, args: readonly string[], group: boolean) {
  const child = execa(process.execPath, [CLI_PATH, ...args], {
    cwd: p.dir,
    reject: false,
    env: { NO_COLOR: '1', CI: '1', GIT_CEILING_DIRECTORIES: p.root },
    stdin: 'ignore',
    detached: group,
  });
  try {
    const until = Date.now() + 10_000;
    while ((await p.steps()).length === 0) {
      if (Date.now() > until) throw new Error('typecheck did not start');
      await new Promise((r) => setTimeout(r, 25));
    }
    if (group && child.pid !== undefined) process.kill(-child.pid, 'SIGINT');
    else child.kill('SIGINT');
  } finally {
    await writeFile(path.join(p.dir, 'release'), '');
  }
  return child;
}

describe.skipIf(process.platform === 'win32')('verify Ctrl-C (script-fixes AC9)', () => {
  it('AC9: SIGINT to the process group during typecheck → exit 130, lint and test not run', async () => {
    const p = await project();
    const r = await interrupt(p, ['verify'], true);
    expect(r.exitCode).toBe(130);
    expect(await p.steps()).toEqual(['typecheck CI=true']);
  });

  it('AC9: SIGINT to the CLI alone during typecheck → exit 130, lint and test not run', async () => {
    const p = await project();
    const r = await interrupt(p, ['verify'], false);
    expect(r.exitCode).toBe(130);
    expect(await p.steps()).toEqual(['typecheck CI=true']);
  });

  it('AC9: `--save-baseline` in a clean git repo, SIGINT to the group → exit 130, no baseline written', async () => {
    const p = await project();
    await writeFile(path.join(p.dir, '.gitignore'), 'steps.log\nrelease\n');
    await gitInit(p.dir);
    await gitCommitAll(p.dir);
    const r = await interrupt(p, ['verify', '--save-baseline'], true);
    expect(r.exitCode).toBe(130);
    expect(await p.steps()).toEqual(['typecheck CI=true']);
    expect(await exists(path.join(p.dir, '.maestrokit', 'verify-baseline.json'))).toBe(false);
  });
});
