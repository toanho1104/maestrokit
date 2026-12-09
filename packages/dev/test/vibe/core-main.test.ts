import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { DEV_ROOT, HAS_SPEC, readText, runDev, SPEC_DIR } from './helpers.js';

// AC1: the program moves to the engine; maestrokit's own output does not change by one byte.
const text = (rel: string): string => readFileSync(repoPath(rel), 'utf8');

/** `== <args>` sections of help-before.txt → [args, expected output]. */
async function sections(): Promise<[string, string][]> {
  const raw = await readText(path.join(SPEC_DIR, 'help-before.txt'));
  const out: [string, string][] = [];
  for (const block of raw.split(/^== /m).filter((b) => b.trim() !== '')) {
    const nl = block.indexOf('\n');
    out.push([block.slice(0, nl).trim(), block.slice(nl + 1).replace(/\n+$/, '')]);
  }
  return out;
}

describe('AC1: the program lives in packages/core/src/main.ts', () => {
  it('AC1: core main.ts exports main(edition, fromUrl, argv, io, signal)', () => {
    const src = text('packages/core/src/main.ts');
    expect(src).toMatch(/export\s+(async\s+)?function\s+main\s*\(\s*edition\b[^)]*fromUrl\b[^)]*argv\b[^)]*io\b[^)]*signal\b/s);
  });

  it('AC1: dev main.ts is thin: it calls the engine main with the maestrokit edition and wires no commander itself', () => {
    const src = text('packages/dev/src/main.ts');
    expect(src.split('\n').length).toBeLessThan(60);
    expect(src).toMatch(/@maestrokit\/core\/main\.js/);
    expect(src).not.toMatch(/new Command\(/);
    expect(src).toContain('maestrokit');
  });

  it.skipIf(!HAS_SPEC)('AC1: help-before.txt has the 8 recorded sections', async () => {
    expect((await sections()).map(([a]) => a)).toEqual([
      '--help', '--version', 'init --help', 'update --help', 'uninstall --help', 'verify --help', 'skills add --help', 'detect --help',
    ]);
  });

  it.skipIf(!HAS_SPEC)('AC1: maestrokit --help, --version and each recorded subcommand --help are byte-identical to before', async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'mk-vibe-help-'));
    try {
      const diffs: string[] = [];
      for (const [args, expected] of await sections()) {
        const r = await runDev(args.split(' '), cwd);
        const actual = r.stdout.replace(/\r\n/g, '\n').replace(/\n+$/, '');
        if (r.exitCode !== 0 || actual !== expected) diffs.push(`${args}: exit ${String(r.exitCode)}`);
      }
      expect(diffs).toEqual([]);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it('AC1: maestrokit --version prints the packages/dev version', async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'mk-vibe-ver-'));
    try {
      const pkg = JSON.parse(readFileSync(path.join(DEV_ROOT, 'package.json'), 'utf8')) as { version: string };
      expect((await runDev(['--version'], cwd)).stdout.trim()).toBe(pkg.version);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
