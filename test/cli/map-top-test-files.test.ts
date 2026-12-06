// `maestrokit map --top <n>` leaves test files out of "Most imported:" and `top`, but keeps them in the map.
import { afterEach, describe, expect, it } from 'vitest';
import { setupCodeProject, type CodeProject, type MapFile } from '../helpers/code-project.js';
import { runCli } from '../helpers/run-cli.js';
import { readJson, removeDir } from '../helpers/temp.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

const TEST_FILES = ['test/helpers.ts', 'test/x.test.ts', 'test/y.test.ts', 'test/z.test.ts', 'src/lib/api.spec.ts', 'e2e/login.ts'];

/** fixtures/code/ plus a shared test helper used by three tests, and tests that import app files. */
async function project(): Promise<CodeProject> {
  const p = await setupCodeProject();
  cleanup.push(p.root);
  await p.write('test/helpers.ts', 'export const render = 1;\n');
  for (const n of ['x', 'y', 'z']) {
    await p.write(`test/${n}.test.ts`, "import { render } from './helpers';\nimport { get } from '../src/lib/api';\nexport const t = [render, get];\n");
  }
  await p.write('src/lib/api.spec.ts', "import { get } from './api';\nimport Button from '../components/card';\nexport const s = [get, Button];\n");
  await p.write('e2e/login.ts', "import { render } from '../test/helpers';\nimport { get } from '../src/lib/api';\nexport const e = [render, get];\n");
  return p;
}

/** The fixture's own counts (app importers only). */
const EXPECTED: ReadonlyArray<{ file: string; importers: number; exports: string[] }> = [
  { file: 'src/components/Button.tsx', importers: 2, exports: ['default', 'Button'] },
  { file: 'src/features/auth/index.ts', importers: 2, exports: ['*', 'useAuth'] },
  { file: 'src/features/auth/use-auth.ts', importers: 2, exports: ['useAuth'] },
  { file: 'src/components/card.tsx', importers: 1, exports: ['default'] },
  { file: 'src/features/auth/auth-types.ts', importers: 1, exports: ['AUTH_KEY', 'AuthUser'] },
  { file: 'src/lib/api.ts', importers: 1, exports: ['default', 'get', 'BASE_URL', 'ApiResult'] },
];

function topLines(stdout: string): string[] {
  const all = stdout.replace(/\r\n/g, '\n').split('\n');
  const head = all.indexOf('Most imported:');
  if (head === -1) throw new Error(`no "Most imported:" line in:\n${stdout}`);
  const out: string[] = [];
  for (const l of all.slice(head + 1)) {
    if (!l.startsWith('  ')) break;
    out.push(l);
  }
  return out;
}

describe('maestrokit map --top skips test files (CLI)', () => {
  it('AC4: "Most imported:" lists only app files, counted by app importers', async () => {
    const p = await project();
    const r = await runCli(['map', '--top', '20'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(topLines(r.stdout).map((l) => l.split(' — ')[0])).toEqual(EXPECTED.map((e) => `  ${String(e.importers)} ${e.file}`));
  });

  it('AC4: --json `top` lists only app files, counted by app importers', async () => {
    const p = await project();
    const r = await runCli(['map', '--json', '--top', '20'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect((JSON.parse(r.stdout) as { top?: unknown }).top).toEqual(EXPECTED);
  });

  it('AC4: map without --top keeps test files in files.json and prints no "Most imported:"', async () => {
    const p = await project();
    const r = await runCli(['map'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).not.toContain('Most imported:');
    const m = await readJson<MapFile>(p.abs('.maestrokit/knowledge/map/files.json'));
    const paths = m.files.map((f) => f.path);
    for (const t of TEST_FILES) expect(paths, t).toContain(t);
    const x = m.files.find((f) => f.path === 'test/x.test.ts');
    expect(x?.imports.map((i) => i.resolved)).toEqual(['test/helpers.ts', 'src/lib/api.ts']);
  });
});
