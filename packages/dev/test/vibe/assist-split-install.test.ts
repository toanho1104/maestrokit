import { existsSync, readdirSync, statSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupProject } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir } from '../helpers/temp.js';
import { codexProject, INIT_CODEX, readNorm } from './codex-helpers.js';
import { HAS_VIBE, runVibe, VIBE_ROOT } from './helpers.js';

// AC9: `init` (Claude Code and Codex) installs the four new reference files of mk-assist, `update` restores one, and every path the texts point to exists.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const NAMES = ['run.md', 'spec.md', 'fast-path.md', 'go-back.md'];
const rel = (n: string): string => `.maestrokit/steps/mk-assist/references/${n}`;
const source = (n: string): Promise<string> => readNorm(path.join(VIBE_ROOT, 'shared', 'mk-assist', 'references', n));

async function claude(): Promise<{ abs: (r: string) => string; run: (a: string[]) => ReturnType<typeof runVibe> }> {
  const s = await setupProject('bare');
  const home = await makeTempDir('mk-home-');
  cleanup.push(s.root, home);
  const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
  return { abs: (r) => path.join(s.projectDir, ...r.split('/')), run: (a) => runVibe(a, s.projectDir, env) };
}

/** Every file under `dir` (relative paths with `/`), skipping `.git`. */
function walk(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    if (n === '.git' || n === 'node_modules') continue;
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

/** The `.maestrokit/steps/...md` paths named by the markdown files of an installed tree that do not exist in it. */
async function missingPaths(root: string, skip: readonly string[] = []): Promise<string[]> {
  const mds = walk(root).filter((f) => f.endsWith('.md') && (f === 'AGENTS.md' || f.startsWith('.maestrokit/steps/') || f.startsWith('.claude/') || f.startsWith('.codex/')));
  const named = new Set<string>();
  for (const f of mds) {
    const t = await readFile(path.join(root, f), 'utf8');
    for (const m of t.matchAll(/\.maestrokit\/steps\/[A-Za-z0-9_./-]+\.md/g)) named.add(m[0]);
  }
  return [...named].filter((p) => !skip.includes(p) && !existsSync(path.join(root, ...p.split('/')))).sort();
}

describe.skipIf(!HAS_VIBE)('AC9: the new mk-assist references are installed and restored', () => {
  it('AC9: the package has the four source files', () => {
    for (const n of NAMES) expect(existsSync(path.join(VIBE_ROOT, 'shared', 'mk-assist', 'references', n)), n).toBe(true);
  });

  it('AC9: init for Claude Code installs run.md, spec.md, fast-path.md and go-back.md, equal to the package files, and lists them in install.json', async () => {
    const p = await claude();
    const r = await p.run(['init', '--learn', 'skip']);
    expect(r.exitCode, r.stderr).toBe(0);
    const record = JSON.parse(await readFile(p.abs('.maestrokit/install.json'), 'utf8')) as { files: { path: string }[] };
    for (const n of NAMES) {
      expect(await exists(p.abs(rel(n))), rel(n)).toBe(true);
      expect(await readNorm(p.abs(rel(n))), n).toBe(await source(n));
      expect(record.files.map((f) => f.path), n).toContain(rel(n));
    }
  });

  it('AC9: init --agent codex installs the same four files, equal to the package files', async () => {
    const p = await codexProject(cleanup);
    const r = await p.run(INIT_CODEX);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const n of NAMES) {
      expect(await exists(p.abs(rel(n))), rel(n)).toBe(true);
      expect(await readNorm(p.abs(rel(n))), n).toBe(await source(n));
    }
  });

  it.each(NAMES)('AC9: update restores a deleted %s (Claude Code); uninstall removes it', async (n) => {
    const p = await claude();
    expect((await p.run(['init', '--learn', 'skip'])).exitCode).toBe(0);
    await rm(p.abs(rel(n)), { force: true });
    const u = await p.run(['update']);
    expect(u.exitCode, u.stderr).toBe(0);
    expect(await exists(p.abs(rel(n)))).toBe(true);
    const x = await p.run(['uninstall', '--yes']);
    expect(x.exitCode, x.stderr).toBe(0);
    expect(await exists(p.abs(rel(n)))).toBe(false);
  });

  it('AC9: update restores a deleted run.md on Codex', async () => {
    const p = await codexProject(cleanup);
    expect((await p.run(INIT_CODEX)).exitCode).toBe(0);
    await rm(p.abs(rel('run.md')), { force: true });
    const u = await p.run(['update']);
    expect(u.exitCode, u.stderr).toBe(0);
    expect(await exists(p.abs(rel('run.md')))).toBe(true);
  });

  it('AC9: every .maestrokit/steps path the installed texts name exists in the Claude Code tree (mk-rules.md sits under .claude/rules there)', async () => {
    const s = await setupProject('bare');
    const home = await makeTempDir('mk-home-');
    cleanup.push(s.root, home);
    const r = await runVibe(['init', '--learn', 'skip'], s.projectDir, { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await missingPaths(s.projectDir, ['.maestrokit/steps/mk-rules.md'])).toEqual([]);
    expect(await exists(path.join(s.projectDir, '.claude', 'rules', 'mk-rules.md'))).toBe(true);
  });

  it('AC9: every .maestrokit/steps path the installed texts name exists in the Codex tree', async () => {
    const p = await codexProject(cleanup);
    expect((await p.run(INIT_CODEX)).exitCode).toBe(0);
    expect(await missingPaths(p.dir)).toEqual([]);
  });
});
