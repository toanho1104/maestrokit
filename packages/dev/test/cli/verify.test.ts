import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { ANSI_ESCAPE, CLI_PATH, runCli } from '../helpers/run-cli.js';
import { repoPath } from '../helpers/repo-root.js';
import { removeDir } from '../helpers/temp.js';
import { PASSING_SCRIPTS, pathWith, setupVerifyProject, step, type VerifyProject, type VerifyProjectOptions } from '../helpers/verify-project.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(options: VerifyProjectOptions): Promise<VerifyProject> {
  const p = await setupVerifyProject(options);
  cleanup.push(p.root);
  return p;
}
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');

describe('maestrokit verify (CLI)', () => {
  it('AC1: real npm, passing scripts → three ✔ lines, exit 0, CI=true', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const r = await runCli(['verify'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(lines(r.stdout)).toEqual(['✔ typecheck', '✔ lint', '✔ test']);
    expect(await p.steps()).toEqual(['typecheck CI=true', 'lint CI=true', 'test CI=true']);
  });

  it('AC1: pnpm-lock.yaml → pnpm runs the scripts', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS, lockfile: 'pnpm-lock.yaml' });
    const r = await runCli(['verify'], { cwd: p.dir, env: { PATH: pathWith(p.binDir) } });
    expect(r.exitCode, r.stderr).toBe(0);
    expect((await p.managerCalls()).map((c) => c.split(' ')[0])).toEqual(['pnpm', 'pnpm', 'pnpm']);
  });

  it('AC2: real npm, failing test → ✖ test (exit 3) + last 15 lines, exit 1, no colour', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, test: step('test', 3, 30) } });
    const r = await runCli(['verify'], { cwd: p.dir });
    expect(r.exitCode).toBe(1);
    const out = lines(r.stdout);
    expect(out.slice(0, 3)).toEqual(['✔ typecheck', '✔ lint', '✖ test (exit 3)']);
    expect(out.slice(3).map((l) => l.trim())).toEqual(Array.from({ length: 15 }, (_, i) => `test-out-${String(i + 16).padStart(2, '0')}`));
    expect(r.stdout + r.stderr).not.toMatch(ANSI_ESCAPE);
  });

  it('AC4: --json → one JSON object on stdout, exit follows ok', async () => {
    const p = await project({ scripts: { typecheck: PASSING_SCRIPTS.typecheck!, test: step('test', 2, 1) } });
    const r = await runCli(['verify', '--json'], { cwd: p.dir });
    expect(r.exitCode).toBe(1);
    const data = JSON.parse(r.stdout) as { ok: boolean; steps: { name: string; status: string; exitCode: number | null; command: string | null; tail: string[] }[] };
    expect(data.ok).toBe(false);
    expect(data.steps.map((s) => [s.name, s.status, s.exitCode])).toEqual([
      ['typecheck', 'pass', 0],
      ['lint', 'skipped', null],
      ['test', 'fail', 2],
    ]);
    expect(data.steps[2]?.tail.map((l) => l.trim())).toContain('test-out-01');
  });

  it('BR6: unknown flag → exit 2, no script runs', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const r = await runCli(['verify', '--bogus'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--bogus');
    expect(await p.steps()).toEqual([]);
  });

  it('plan Errors: invalid package.json → exit 1 with a message on stderr', async () => {
    const p = await project({ manifestText: '{ not json' });
    const r = await runCli(['verify'], { cwd: p.dir });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toMatch(/package\.json/);
  });

  it('BR6: --help names verify and --json', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const r = await runCli(['verify', '--help'], { cwd: p.dir });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain('--json');
  });
});

describe('maestrokit verify — F1, F3 (code-map BR8, AC7)', () => {
  it('AC7 F1: invalid package.json → stderr hints "Fix package.json, then run maestrokit verify again."', async () => {
    const p = await project({ manifestText: '{ not json' });
    const r = await runCli(['verify'], { cwd: p.dir });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('Fix package.json, then run maestrokit verify again.');
    expect(r.stderr).not.toContain('maestrokit init again');
  });

  // POSIX only: Windows has no SIGINT to send to a child process (TV-08); the integration test covers the logic everywhere.
  it.skipIf(process.platform === 'win32')('AC7 F3: Ctrl-C (SIGINT) during typecheck → lint and test not run, exit 130', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, typecheck: 'node hang.js typecheck' } });
    await writeFile(
      path.join(p.dir, 'hang.js'),
      "const fs = require('node:fs');\nfs.appendFileSync('steps.log', process.argv[2] + ' CI=' + process.env.CI + '\\n');\nconst until = Date.now() + 10000;\nconst t = setInterval(() => { if (fs.existsSync('release') || Date.now() > until) { clearInterval(t); process.exit(0); } }, 25);\n",
    );
    const child = execa(process.execPath, [CLI_PATH, 'verify'], { cwd: p.dir, reject: false, env: { NO_COLOR: '1', CI: '1' }, stdin: 'ignore' });
    try {
      const until = Date.now() + 10_000;
      while ((await p.steps()).length === 0) {
        if (Date.now() > until) throw new Error('typecheck did not start');
        await new Promise((r) => setTimeout(r, 25));
      }
      child.kill('SIGINT');
    } finally {
      await writeFile(path.join(p.dir, 'release'), '');
    }
    const r = await child;
    expect(r.exitCode).toBe(130);
    expect(await p.steps()).toEqual(['typecheck CI=true']);
  });
});

describe('maestrokit verify --save-baseline (verify baseline)', () => {
  // Real tsc from this repo's node_modules on a temp project: proves the parser on live output, not only captured text.
  const TSC = JSON.stringify(repoPath('node_modules/typescript/bin/tsc'));
  const TSCONFIG = `${JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', skipLibCheck: true, types: [] }, include: ['src'] })}\n`;
  const A_BAD = "export const n: number = 'x';\n";
  async function tscProject(files: Record<string, string>): Promise<VerifyProject> {
    const p = await project({ scripts: { typecheck: `node ${TSC} -p .` } });
    await writeFile(path.join(p.dir, 'tsconfig.json'), TSCONFIG);
    await mkdir(path.join(p.dir, 'src'), { recursive: true });
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(p.dir, 'src', name), text);
    return p;
  }

  it('AC1: real tsc error → --save-baseline exit 0, file holds the key', async () => {
    const p = await tscProject({ 'a.ts': A_BAD });
    const r = await runCli(['verify', '--save-baseline'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/Baseline saved: 1 failures \(\.maestrokit\/verify-baseline\.json\)/);
    const data = JSON.parse(await readFile(path.join(p.dir, '.maestrokit', 'verify-baseline.json'), 'utf8')) as { steps: { typecheck?: { keys: string[] } } };
    expect(data.steps.typecheck?.keys).toEqual(["typecheck|src/a.ts|TS2322|Type 'string' is not assignable to type 'number'."]);
  });

  it('AC2: unchanged code → exit 0 and `✔ typecheck: 1 pre-existing (ignored)`', async () => {
    const p = await tscProject({ 'a.ts': A_BAD });
    expect((await runCli(['verify', '--save-baseline'], { cwd: p.dir })).exitCode).toBe(0);
    const r = await runCli(['verify'], { cwd: p.dir });
    expect(r.exitCode, r.stdout).toBe(0);
    expect(lines(r.stdout)).toContain('✔ typecheck: 1 pre-existing (ignored)');
  });

  it('AC3 + AC4: error moved down 5 lines stays ignored; a new error in another file → exit 1, only it listed', async () => {
    const p = await tscProject({ 'a.ts': A_BAD });
    expect((await runCli(['verify', '--save-baseline'], { cwd: p.dir })).exitCode).toBe(0);
    await writeFile(path.join(p.dir, 'src', 'a.ts'), `\n\n\n\n\n${A_BAD}`);
    const moved = await runCli(['verify'], { cwd: p.dir });
    expect(moved.exitCode, moved.stdout).toBe(0);
    await writeFile(path.join(p.dir, 'src', 'b.ts'), 'export const s: string = 1;\n');
    const r = await runCli(['verify'], { cwd: p.dir });
    expect(r.exitCode).toBe(1);
    const out = lines(r.stdout).map((l) => l.trim());
    expect(out).toContain("src/b.ts(1): TS2322 — Type 'number' is not assignable to type 'string'.");
    expect(r.stdout).not.toContain('src/a.ts');
  });

  it('AC10: --json has baseline, per-step failures/preExisting/parsed, and the old fields', async () => {
    const p = await tscProject({ 'a.ts': A_BAD });
    await runCli(['verify', '--save-baseline'], { cwd: p.dir });
    const r = await runCli(['verify', '--json'], { cwd: p.dir });
    expect(r.exitCode).toBe(0);
    const data = JSON.parse(r.stdout) as { ok: boolean; interrupted: boolean; baseline: boolean; steps: Record<string, unknown>[] };
    expect(data).toMatchObject({ ok: true, interrupted: false, baseline: true });
    expect(data.steps[0]).toMatchObject({ name: 'typecheck', status: 'pass', preExisting: 1, failures: [], parsed: true });
    for (const s of data.steps) for (const k of ['name', 'command', 'status', 'exitCode', 'tail', 'failures', 'preExisting', 'parsed']) expect(s).toHaveProperty(k);
  });

  it('plan Errors: baseline cannot be written (.maestrokit is a file) → exit 1, message on stderr', async () => {
    const p = await tscProject({ 'a.ts': A_BAD });
    await writeFile(path.join(p.dir, '.maestrokit'), 'not a folder');
    const r = await runCli(['verify', '--save-baseline'], { cwd: p.dir });
    expect(r.exitCode).toBe(1);
    expect(r.stderr.trim()).not.toBe('');
  });

  it('BR1: --help lists --save-baseline', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    const r = await runCli(['verify', '--help'], { cwd: p.dir });
    expect(r.stdout).toContain('--save-baseline');
  });
});
