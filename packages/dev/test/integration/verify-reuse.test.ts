import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { BASELINE_FILE } from '@maestrokit/core/verify-baseline.js';
import { git, gitCommitAll, gitInit } from '../helpers/git.js';
import { createTestIo } from '../helpers/io.js';
import { exists, removeDir } from '../helpers/temp.js';
import { pathWith, setupVerifyProject, type VerifyProject } from '../helpers/verify-project.js';
import { testPackageInfo } from '../helpers/project.js';

// script-fixes BR4 / BR5: the baseline stores the commit; `--save-baseline` on the same clean commit runs nothing.
// Each script is `node mark.js <name> <file> [code]`: appends <name> to ran.log (git-ignored), prints <file>
// and exits <code> when it printed something — so a test can see whether any script ran.
const MARK_JS = `const fs = require('node:fs');
const [name, file, code = '1'] = process.argv.slice(2);
fs.appendFileSync('ran.log', name + '\\n');
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
process.stdout.write(text);
process.exit(text.trim() === '' ? 0 : Number(code));
`;
const SCRIPTS = { typecheck: 'node mark.js typecheck tc.txt 2', lint: 'node mark.js lint lint.txt 1', test: 'node mark.js test test.txt 1' };
const TS_A = "src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n";
const TS_B = "src/b.ts(10,1): error TS2304: Cannot find name 'foo'.\n";

const cleanup: string[] = [];
let savedPath: string | undefined;
let savedCeiling: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
  else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

/** Verify project with typecheck output `tc`; committed in a git repo unless `noGit`. */
async function project(o: { tc?: string; noGit?: boolean } = {}): Promise<VerifyProject> {
  const p = await setupVerifyProject({ scripts: SCRIPTS });
  cleanup.push(p.root);
  process.env.PATH = pathWith(p.binDir);
  process.env.GIT_CEILING_DIRECTORIES = p.root;
  await writeFile(path.join(p.dir, 'mark.js'), MARK_JS);
  await writeFile(path.join(p.dir, 'tc.txt'), o.tc ?? TS_A + TS_B);
  await writeFile(path.join(p.dir, '.gitignore'), 'ran.log\nsteps.log\n');
  if (o.noGit !== true) {
    await gitInit(p.dir);
    await gitCommitAll(p.dir);
  }
  return p;
}
const baselinePath = (p: VerifyProject): string => path.join(p.dir, ...BASELINE_FILE.split('/'));
const ranLog = (p: VerifyProject): string => path.join(p.dir, 'ran.log');
const head = async (p: VerifyProject): Promise<string> => (await git(p.dir, ['rev-parse', 'HEAD'])).trim();
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');

async function run(p: VerifyProject, flags: { json?: boolean; saveBaseline?: boolean } = {}) {
  const t = createTestIo(p.dir);
  const code = await verifyCommand({ pkg: await testPackageInfo(), cwd: p.dir, io: t.io, signal: new AbortController().signal, json: flags.json === true, saveBaseline: flags.saveBaseline === true });
  return { code, stdout: t.stdout(), stderr: t.stderr() };
}
const save = (p: VerifyProject, json = false) => run(p, { saveBaseline: true, json });
const savedJson = async (p: VerifyProject): Promise<Record<string, unknown>> => JSON.parse(await readFile(baselinePath(p), 'utf8')) as Record<string, unknown>;
/** save once, then forget that the scripts ran */
async function saveAndReset(p: VerifyProject): Promise<void> {
  expect((await save(p)).code).toBe(0);
  expect(await exists(ranLog(p))).toBe(true);
  await rm(ranLog(p));
}

describe('baseline stores the commit (script-fixes BR4, AC5)', () => {
  it('AC5: clean git repo → baseline `commit` = git rev-parse HEAD', async () => {
    const p = await project();
    await save(p);
    expect((await savedJson(p)).commit).toBe(await head(p));
  });

  it('AC5: a modified tracked file → `commit: null`', async () => {
    const p = await project();
    await writeFile(path.join(p.dir, 'tc.txt'), TS_A);
    await save(p);
    expect(await savedJson(p)).toHaveProperty('commit', null);
  });

  it('AC5: a new untracked file → `commit: null`', async () => {
    const p = await project();
    await writeFile(path.join(p.dir, 'new.ts'), 'n\n');
    await save(p);
    expect(await savedJson(p)).toHaveProperty('commit', null);
  });

  it('AC5: no git → `commit: null`', async () => {
    const p = await project({ noGit: true });
    await save(p);
    expect(await savedJson(p)).toHaveProperty('commit', null);
  });

  it('BR4: the file is still version 1', async () => {
    const p = await project();
    await save(p);
    expect((await savedJson(p)).version).toBe(1);
  });
});

describe('--save-baseline reuses a baseline of the same clean commit (script-fixes BR5, AC6)', () => {
  it('AC6: second save on the same clean commit → no script runs, reused line with the count, exit 0, file unchanged', async () => {
    const p = await project();
    await saveAndReset(p);
    const before = await readFile(baselinePath(p), 'utf8');
    const r = await save(p);
    expect(r.code).toBe(0);
    expect(await exists(ranLog(p))).toBe(false);
    expect(lines(r.stdout)).toEqual(['Baseline reused: 2 failures (same commit, no changes)']);
    expect(await readFile(baselinePath(p), 'utf8')).toBe(before);
  });

  it('plan: the count is every saved key across steps', async () => {
    const p = await project();
    await writeFile(path.join(p.dir, 'test.txt'), ' FAIL  src/a.test.ts > a > b\n');
    await gitCommitAll(p.dir, 'test output');
    await saveAndReset(p);
    const r = await save(p);
    expect(lines(r.stdout)).toEqual(['Baseline reused: 3 failures (same commit, no changes)']);
  });

  it('plan: --json → {"reused":true,"failures":n}, no script runs', async () => {
    const p = await project();
    await saveAndReset(p);
    const r = await save(p, true);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ reused: true, failures: 2 });
    expect(await exists(ranLog(p))).toBe(false);
  });

  it('AC6: after a new commit → scripts run and the baseline is saved with the new commit', async () => {
    const p = await project();
    await saveAndReset(p);
    await writeFile(path.join(p.dir, 'tc.txt'), TS_A);
    await gitCommitAll(p.dir, 'next');
    const r = await save(p);
    expect(r.code).toBe(0);
    expect(await exists(ranLog(p))).toBe(true);
    expect(r.stdout).toContain('Baseline saved: 1 failures');
    expect((await savedJson(p)).commit).toBe(await head(p));
  });

  it('AC6: a modified tracked file → scripts run', async () => {
    const p = await project();
    await saveAndReset(p);
    await writeFile(path.join(p.dir, 'tc.txt'), TS_A);
    const r = await save(p);
    expect(await exists(ranLog(p))).toBe(true);
    expect(r.stdout).toContain('Baseline saved: 1 failures');
    expect(r.stdout).not.toContain('Baseline reused');
  });

  it('AC6: a new untracked file → scripts run', async () => {
    const p = await project();
    await saveAndReset(p);
    await writeFile(path.join(p.dir, 'new.ts'), 'n\n');
    const r = await save(p);
    expect(await exists(ranLog(p))).toBe(true);
    expect(r.stdout).not.toContain('Baseline reused');
  });

  it('AC6: an old baseline without `commit` → scripts run', async () => {
    const p = await project();
    await mkdir(path.dirname(baselinePath(p)), { recursive: true });
    await writeFile(baselinePath(p), `${JSON.stringify({ version: 1, steps: { typecheck: { failed: true, parsed: true, keys: [] } } })}\n`);
    const r = await save(p);
    expect(r.code).toBe(0);
    expect(await exists(ranLog(p))).toBe(true);
    expect(r.stdout).toContain('Baseline saved: 2 failures');
  });

  it('BR5: a baseline saved with `commit: null` → the next save runs even when the tree is now clean', async () => {
    const p = await project();
    await writeFile(path.join(p.dir, 'new.ts'), 'n\n');
    await saveAndReset(p);
    await rm(path.join(p.dir, 'new.ts'));
    const r = await save(p);
    expect(await exists(ranLog(p))).toBe(true);
    expect(r.stdout).not.toContain('Baseline reused');
  });

  it('BR5: no git → the second save runs', async () => {
    const p = await project({ noGit: true });
    await saveAndReset(p);
    const r = await save(p);
    expect(await exists(ranLog(p))).toBe(true);
    expect(r.stdout).not.toContain('Baseline reused');
  });

  it('BR5: plain `verify` (no --save-baseline) on the same clean commit still runs the scripts', async () => {
    const p = await project();
    await saveAndReset(p);
    const r = await run(p);
    expect(r.code).toBe(0);
    expect(await exists(ranLog(p))).toBe(true);
    expect(lines(r.stdout)).toContain('✔ typecheck: 2 pre-existing (ignored)');
  });

  it('BR5: deleting the baseline file forces a fresh run', async () => {
    const p = await project();
    await saveAndReset(p);
    await rm(baselinePath(p));
    const r = await save(p);
    expect(await exists(ranLog(p))).toBe(true);
    expect(r.stdout).toContain('Baseline saved: 2 failures');
  });
});
