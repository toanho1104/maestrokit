import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { structureFromTemplate } from '../helpers/code-project.js';
import { gitCommitAll, gitInit } from '../helpers/git.js';
import { ANSI_ESCAPE, runCli } from '../helpers/run-cli.js';
import { makeTempDir, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function gitProject(o: { structure?: string | false } = {}): Promise<{ dir: string; write(rel: string): Promise<void> }> {
  const root = await makeTempDir('mk-check-cli-');
  cleanup.push(root);
  const dir = path.join(root, 'project');
  const write = (rel: string) => writeText(path.join(dir, ...rel.split('/')), 'export const x = 1;\n');
  await writeText(path.join(dir, 'package.json'), '{ "name": "p", "private": true }\n');
  await gitInit(dir);
  await gitCommitAll(dir, 'base');
  await writeText(path.join(dir, '.git', 'info', 'exclude'), '.maestrokit/\ndocs/\n');
  if (o.structure !== false) {
    const template = await readFile(path.join(REPO_ROOT, 'shared', 'mk-plan', 'references', 'structure-expo.md'), 'utf8');
    await writeText(path.join(dir, ...(o.structure ?? '.maestrokit/knowledge').split('/'), 'structure.md'), structureFromTemplate(template));
  }
  return { dir, write };
}
const lines = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');

describe('maestrokit check-structure (CLI)', () => {
  it('AC5: new files → one "✖ <file> — no structure row fits" per miss, exit 0, no colour', async () => {
    const p = await gitProject();
    await p.write('src/features/cart/screens/cart-screen.tsx');
    await p.write('src/random/x.ts');
    await p.write('src/x.test.ts');
    const r = await runCli(['check-structure'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const misses = lines(r.stdout).filter((l) => l.startsWith('✖'));
    expect(misses).toEqual(['✖ src/random/x.ts — no structure row fits']);
    expect(r.stdout).not.toContain('cart-screen.tsx — no structure row fits');
    expect(r.stdout).not.toContain('x.test.ts — no structure row fits');
    expect(r.stdout + r.stderr).not.toMatch(ANSI_ESCAPE);
  });

  it('AC5 (BR6): explicit files as arguments', async () => {
    const p = await gitProject();
    const r = await runCli(['check-structure', 'src/other/y.ts', 'src/lib/http.ts'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(lines(r.stdout).filter((l) => l.startsWith('✖'))).toEqual(['✖ src/other/y.ts — no structure row fits']);
  });

  it('AC5 (BR6): no structure.md → a message, exit 0', async () => {
    const p = await gitProject({ structure: false });
    await p.write('src/random/x.ts');
    const r = await runCli(['check-structure'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect((r.stdout + r.stderr).trim()).not.toBe('');
    expect(r.stdout).not.toContain('no structure row fits');
  });

  it('AC8 (BR9): --json → one JSON object', async () => {
    const p = await gitProject();
    await p.write('src/random/x.ts');
    const r = await runCli(['check-structure', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.trim().split('\n')).toHaveLength(1);
    const data: unknown = JSON.parse(r.stdout);
    expect(typeof data === 'object' && data !== null && !Array.isArray(data)).toBe(true);
    expect(r.stdout).toContain('src/random/x.ts');
  });

  it('BR9: --knowledge <dir> reads <dir>/structure.md', async () => {
    const p = await gitProject({ structure: 'docs/dev/knowledge' });
    await p.write('src/random/x.ts');
    const r = await runCli(['check-structure', '--knowledge', 'docs/dev/knowledge'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('✖ src/random/x.ts — no structure row fits');
  });

  it('plan Errors: unknown flag → exit 2', async () => {
    const p = await gitProject();
    const r = await runCli(['check-structure', '--bogus'], { cwd: p.dir });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--bogus');
  });
});
