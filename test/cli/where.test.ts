import { afterEach, describe, expect, it } from 'vitest';
import { setupCodeProject, type CodeProject } from '../helpers/code-project.js';
import { runCli } from '../helpers/run-cli.js';
import { exists, removeDir } from '../helpers/temp.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<CodeProject> {
  const p = await setupCodeProject();
  cleanup.push(p.root);
  return p;
}

describe('maestrokit where (CLI)', () => {
  it('AC4: where useAuth (no map yet) → defining file and both importers, exit 0', async () => {
    const p = await project();
    const r = await runCli(['where', 'useAuth'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    for (const f of ['src/features/auth/use-auth.ts', 'src/features/auth/screens/login-screen.tsx', 'src/features/profile/screens/profile-screen.tsx']) {
      expect(r.stdout).toContain(f);
    }
    expect(r.stdout).not.toContain('src/features/settings/settings-screen.tsx');
  });

  it('AC4 (BR4): where refreshes the map first — a new export is found without running map', async () => {
    const p = await project();
    await runCli(['map'], { cwd: p.dir });
    await p.write('src/hooks/use-theme.ts', 'export function useTheme() {}\n');
    const r = await runCli(['where', 'useTheme'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('src/hooks/use-theme.ts');
  });

  it('AC4 (BR5): nothing found → "no export named nope", exit 0', async () => {
    const p = await project();
    const r = await runCli(['where', 'nope'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('no export named nope');
  });

  it('AC8 (BR9): --json → one JSON object naming the files', async () => {
    const p = await project();
    const r = await runCli(['where', 'useAuth', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.trim().split('\n')).toHaveLength(1);
    const data: unknown = JSON.parse(r.stdout);
    expect(typeof data === 'object' && data !== null && !Array.isArray(data)).toBe(true);
    expect(r.stdout).toContain('src/features/auth/use-auth.ts');
    expect(r.stdout).toContain('src/features/profile/screens/profile-screen.tsx');
  });

  it('AC8 (BR9): --json with nothing found → still one JSON object, exit 0', async () => {
    const p = await project();
    const r = await runCli(['where', 'nope', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const data: unknown = JSON.parse(r.stdout);
    expect(typeof data === 'object' && data !== null && !Array.isArray(data)).toBe(true);
  });

  it('BR9: --knowledge <dir> → the map is kept in <dir>/map/', async () => {
    const p = await project();
    const r = await runCli(['where', 'useAuth', '--knowledge', 'docs/dev/knowledge'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(p.abs('docs/dev/knowledge/map/files.json'))).toBe(true);
  });

  it('plan Errors: missing <name> → exit 2', async () => {
    const p = await project();
    const r = await runCli(['where'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
  });

  it('plan Errors: unknown flag → exit 2', async () => {
    const p = await project();
    const r = await runCli(['where', 'useAuth', '--bogus'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--bogus');
  });
});
