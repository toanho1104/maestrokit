import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/temp.js';

interface Step { uses?: string; run?: string; with?: Record<string, unknown> }
interface Job { 'runs-on'?: unknown; strategy?: { matrix?: Record<string, unknown>; 'fail-fast'?: boolean }; steps?: Step[] }
interface Workflow { on?: Record<string, { branches?: string[] } | null>; jobs?: Record<string, Job> }

async function workflow(): Promise<Workflow> {
  return parse(await readFile(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')) as Workflow;
}
const runs = (job: Job): string => (job.steps ?? []).map((s) => s.run ?? '').join('\n');

describe('CI workflow (AC4, BR3)', () => {
  it('TC4a: triggers on push and pull_request for dev and main', async () => {
    const wf = await workflow();
    expect([...(wf.on?.push?.branches ?? [])].sort()).toEqual(['dev', 'main']);
    expect([...(wf.on?.pull_request?.branches ?? [])].sort()).toEqual(['dev', 'main']);
  });

  it('TC4b: one matrix job {ubuntu, macos, windows} × Node {22, 24, 26} runs build, lint, typecheck, test', async () => {
    const jobs = Object.values((await workflow()).jobs ?? {}).filter((j) => j.strategy?.matrix);
    expect(jobs).toHaveLength(1);
    const job = jobs[0] as Job;
    const matrix = job.strategy?.matrix ?? {};
    expect([...((matrix.os as string[]) ?? [])].sort()).toEqual(['macos-latest', 'ubuntu-latest', 'windows-latest']);
    expect(((matrix.node as unknown[]) ?? []).map(String).sort()).toEqual(['22', '24', '26']);
    expect(job.strategy?.['fail-fast']).toBe(false);
    const script = runs(job);
    for (const cmd of ['npm ci', 'npm run build', 'npm run lint', 'npm run typecheck', 'npm test']) expect(script, cmd).toContain(cmd);
  });

  it('TC4c: commit lint, check:skills and the Node 18 guard run once, in a job without a matrix', async () => {
    const jobs = Object.values((await workflow()).jobs ?? {});
    const withCommitlint = jobs.filter((j) => runs(j).includes('commitlint'));
    const withCheck = jobs.filter((j) => runs(j).includes('npm run check:skills'));
    expect(withCommitlint).toHaveLength(1);
    expect(withCheck).toHaveLength(1);
    const checks = withCheck[0] as Job;
    expect(checks.strategy?.matrix).toBeUndefined();
    expect(withCommitlint[0]).toBe(checks);
    const nodeVersions = (checks.steps ?? []).map((s) => s.with?.['node-version']);
    expect(nodeVersions.some((v) => (typeof v === 'string' || typeof v === 'number') && String(v) === '18')).toBe(true);
    expect(runs(checks)).toContain('node dist/cli.js init');
  });
});
