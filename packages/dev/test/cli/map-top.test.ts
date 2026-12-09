// /mk-learn (AC4, BR4): `maestrokit map --top <n>` lists the most-imported files (Shared candidates).
import { afterEach, describe, expect, it } from 'vitest';
import { setupCodeProject, type CodeProject } from '../helpers/code-project.js';
import { runCli } from '../helpers/run-cli.js';
import { removeDir } from '../helpers/temp.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

/**
 * fixtures/code/ plus three files: `many.ts` (6 exports), `polyfill.ts` (no exports, imported for its side effect)
 * and `use-many.ts`, which imports both. Known importer counts (regex reader):
 *   2 Button.tsx (card, login) · 2 auth/index.ts (login, settings) · 2 use-auth.ts (auth/index, profile)
 *   1 card.tsx · 1 auth-types.ts · 1 api.ts · 1 many.ts · 1 polyfill.ts
 */
async function project(): Promise<CodeProject> {
  const p = await setupCodeProject();
  cleanup.push(p.root);
  await p.write('src/lib/many.ts', ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((n, i) => `export const ${n} = ${String(i)};\n`).join(''));
  await p.write('src/lib/polyfill.ts', "console.log('x');\n");
  await p.write('src/lib/use-many.ts', "import './polyfill';\nimport { a1 } from './many';\nexport const u = a1;\n");
  return p;
}

const EXPECTED: ReadonlyArray<{ file: string; importers: number; exports: string[] }> = [
  { file: 'src/components/Button.tsx', importers: 2, exports: ['default', 'Button'] },
  { file: 'src/features/auth/index.ts', importers: 2, exports: ['*', 'useAuth'] },
  { file: 'src/features/auth/use-auth.ts', importers: 2, exports: ['useAuth'] },
  { file: 'src/components/card.tsx', importers: 1, exports: ['default'] },
  { file: 'src/features/auth/auth-types.ts', importers: 1, exports: ['AUTH_KEY', 'AuthUser'] },
  { file: 'src/lib/api.ts', importers: 1, exports: ['default', 'get', 'BASE_URL', 'ApiResult'] },
  { file: 'src/lib/many.ts', importers: 1, exports: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'] },
  { file: 'src/lib/polyfill.ts', importers: 1, exports: [] },
];

/** Lines after `Most imported:` (indented, up to the first non-indented line). */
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

describe('maestrokit map --top (CLI, AC4)', () => {
  it('AC4: prints the usual map line, then "Most imported:" with `<count> <file> — <exports>` sorted by count then path; > 5 exports end in "…", none → no "—"', async () => {
    const p = await project();
    const r = await runCli(['map', '--top', '20'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^map: \d+ files, \d+ re-read/);
    const got = topLines(r.stdout);
    expect(got.map((l) => l.split(' — ')[0])).toEqual(EXPECTED.map((e) => `  ${String(e.importers)} ${e.file}`));
    for (const [i, e] of EXPECTED.entries()) {
      const line = got[i] ?? '';
      if (e.exports.length === 0) {
        expect(line, e.file).not.toContain('—');
        continue;
      }
      const shown = line.split(' — ')[1] ?? '';
      for (const name of e.exports.slice(0, 5)) expect(shown, e.file).toContain(name);
      if (e.exports.length > 5) {
        expect(shown, e.file).not.toContain(e.exports[5]);
        expect(shown, e.file).toMatch(/…$/);
      } else expect(shown, e.file).not.toContain('…');
    }
  });

  it('AC4: --json adds `top: [{ file, importers, exports }]` only with --top; --top 3 keeps the first 3', async () => {
    const p = await project();
    const plain = await runCli(['map', '--json'], { cwd: p.dir });
    expect(plain.exitCode, plain.stderr).toBe(0);
    expect(JSON.parse(plain.stdout) as Record<string, unknown>).not.toHaveProperty('top');
    const r = await runCli(['map', '--json', '--top', '3'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.trim().split('\n')).toHaveLength(1);
    const data = JSON.parse(r.stdout) as { top?: unknown };
    expect(data.top).toEqual(EXPECTED.slice(0, 3));
  });

  it('AC4 (plan Errors): --top 0, -1 or x → exit 2, "✖ --top must be a positive integer" on stderr, map not printed', async () => {
    const p = await project();
    for (const bad of ['0', '-1', 'x']) {
      const r = await runCli(['map', `--top=${bad}`], { cwd: p.dir });
      expect(r.exitCode, `--top ${bad}`).toBe(2);
      expect(r.stderr, `--top ${bad}`).toContain('✖ --top must be a positive integer');
      expect(r.stdout, `--top ${bad}`).not.toContain('Most imported:');
    }
  });
});
