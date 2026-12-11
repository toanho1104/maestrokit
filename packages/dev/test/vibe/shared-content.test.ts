import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '@maestrokit/core/catalog.js';
import { repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { DEV_ROOT, HAS_VIBE, VIBE_ROOT } from './helpers.js';

// AC4: the vibe build copies a fixed list of paths from packages/dev into packages/vibe.
const EXPECTED = ['rules/mk-ask.md', 'shared/mk-design-system', 'shared/mk-doc', 'shared/mk-stack-skill', 'tech', 'THIRD_PARTY.md', 'LICENSE'];
const collect = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(collect) : v && typeof v === 'object' ? Object.values(v).flatMap(collect) : []);
const norm = (s: string): string => s.replace(/\/+$/, '');
const listed = (): string[] => collect(JSON.parse(readFileSync(path.join(VIBE_ROOT, 'shared-content.json'), 'utf8'))).map(norm);

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

describe.skipIf(!HAS_VIBE)('AC4: shared content of maestrokit-vibe', () => {
  it('AC4: shared-content.json lists exactly the agreed paths', () => {
    expect([...listed()].sort()).toEqual([...EXPECTED].sort());
  });

  it('AC4: after the build every listed path exists in packages/vibe', () => {
    for (const rel of EXPECTED) expect(existsSync(path.join(VIBE_ROOT, ...rel.split('/'))), rel).toBe(true);
  });

  it('AC4: the copies are git-ignored (nothing of them is tracked or untracked-visible)', async () => {
    const paths = EXPECTED.map((p) => `packages/vibe/${p}`);
    const r = await execa('git', ['check-ignore', ...paths], { cwd: repoPath('.'), reject: false });
    expect(r.stdout.split('\n').sort()).toEqual([...paths].sort());
  });

  it('AC4: loadCatalog(packages/vibe) sees the vibe agents, skills and rules', async () => {
    const catalog = await loadCatalog(VIBE_ROOT);
    const names = JSON.stringify(catalog);
    for (const n of ['mk-tester', 'mk-developer', 'mk-knowledge', 'mk-implement', 'mk-assist', 'mk-assistant', 'mk-ask']) expect(names, n).toContain(n);
  });

  it('AC4: a listed path missing from packages/dev stops the copy step with a non-zero exit naming it', async () => {
    // A mini repo: packages/dev holds all but one listed path; packages/vibe holds the real script and list.
    const root = await makeTempDir('mk-vibe-copy-');
    cleanup.push(root);
    for (const rel of EXPECTED.filter((p) => p !== 'rules/mk-ask.md')) {
      const dest = path.join(root, 'packages', 'dev', ...rel.split('/'));
      await mkdir(path.dirname(dest), { recursive: true });
      await cp(path.join(DEV_ROOT, ...rel.split('/')), dest, { recursive: true });
    }
    const vibe = path.join(root, 'packages', 'vibe');
    await mkdir(path.join(vibe, 'scripts'), { recursive: true });
    await cp(path.join(VIBE_ROOT, 'scripts', 'copy-shared.mjs'), path.join(vibe, 'scripts', 'copy-shared.mjs'));
    await cp(path.join(VIBE_ROOT, 'shared-content.json'), path.join(vibe, 'shared-content.json'));
    await writeFile(path.join(vibe, 'package.json'), '{"name":"maestrokit-vibe","type":"module"}\n');
    const r = await execa(process.execPath, [path.join(vibe, 'scripts', 'copy-shared.mjs')], { cwd: vibe, reject: false });
    expect(r.exitCode).not.toBe(0);
    expect(`${String(r.stdout)}${String(r.stderr)}`).toContain('rules/mk-ask.md');
  });
});
