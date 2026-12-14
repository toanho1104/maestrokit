import { readdirSync, readFileSync } from 'node:fs';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { hasRootFile, packagePath, repoPath } from '../helpers/repo-root.js';

// The command logic lives in packages/core/src/commands (pure move). AC1–AC4; the retargeted imports of the rest of
// the suite are AC5. AC4 needs the build (the tarball lists dist/): npm run build.

const COMMANDS = ['check-structure', 'detect', 'init', 'learn-step', 'map', 'skills', 'stale', 'uninstall', 'update', 'verify', 'where', 'close-check', 'lookup', 'log', 'minutes'];
const SPEC_DIR = 'docs/dev/specs/2026-12-09-commands-to-core';

const read = (rel: string): string => readFileSync(repoPath(rel), 'utf8').replace(/\r\n/g, '\n');
const json = <T>(rel: string): T => JSON.parse(read(rel)) as T;

describe('commands moved to the engine (AC1–AC4)', () => {
  it('AC1: packages/dev/src holds only cli.ts, main.ts and edition.ts', () => {
    expect(readdirSync(packagePath('src')).sort()).toEqual(['cli.ts', 'edition.ts', 'main.ts']);
  });

  it.each(COMMANDS)('AC1: packages/core/src/commands/%s.ts exists', (name) => {
    expect(hasRootFile(`packages/core/src/commands/${name}.ts`)).toBe(true);
  });

  it('AC1: packages/core/src/commands holds exactly the 15 command modules (the clock-split spec adds log and minutes)', () => {
    const dir = repoPath('packages/core/src/commands');
    const files = hasRootFile('packages/core/src/commands') ? readdirSync(dir).sort() : [];
    expect(files).toEqual(COMMANDS.map((name) => `${name}.ts`).sort());
  });

  it('AC2: the engine main.ts imports every command from ./commands/<name>.js and the editions import none', () => {
    const main = read('packages/core/src/main.ts');
    const imported = [...main.matchAll(/from\s+'(\.\/commands\/[a-z-]+\.js)'/g)].map((m) => m[1]);
    expect(main).not.toMatch(/from\s+'@maestrokit\/core\/commands\//);
    expect([...imported].sort()).toEqual(COMMANDS.map((name) => `./commands/${name}.js`).sort());
    expect(read('packages/dev/src/main.ts')).not.toMatch(/commands\//);
  });

  it('AC2: nothing under packages/core/src imports from packages/dev or from `maestrokit`', () => {
    const walk = (dir: string): string[] =>
      readdirSync(repoPath(dir), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : [],
      );
    const bad = walk('packages/core/src').filter((file) => /from\s+'(?:maestrokit(?:\/[^']*)?|(?:\.\.\/)+dev\/[^']*)'/.test(read(file)));
    expect(bad).toEqual([]);
  });

  it('AC3: packages/core lists @clack/prompts with the same range as maestrokit; maestrokit dependencies unchanged', () => {
    const core = json<{ dependencies?: Record<string, string> }>('packages/core/package.json');
    const dev = json<{ dependencies?: Record<string, string> }>('packages/dev/package.json');
    expect(dev.dependencies?.['@clack/prompts']).toBeDefined();
    expect(core.dependencies?.['@clack/prompts']).toBe(dev.dependencies?.['@clack/prompts']);
    // Every dependency core declares keeps the range maestrokit declares for it.
    for (const [name, range] of Object.entries(core.dependencies ?? {})) {
      if (dev.dependencies?.[name] !== undefined) expect(range, name).toBe(dev.dependencies[name]);
    }
  });

  it('AC3: every third-party module the moved command files import is declared by packages/core', () => {
    const core = json<{ dependencies?: Record<string, string> }>('packages/core/package.json');
    const declared = Object.keys(core.dependencies ?? {});
    const missing: string[] = [];
    for (const name of COMMANDS) {
      const rel = `packages/core/src/commands/${name}.ts`;
      if (!hasRootFile(rel)) {
        missing.push(`${rel} (file missing)`);
        continue;
      }
      for (const m of read(rel).matchAll(/\bfrom\s+'([^'.][^']*)'/g)) {
        const spec = m[1] ?? '';
        if (spec.startsWith('node:')) continue;
        const pkg = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
        if (!declared.includes(pkg)) missing.push(`${rel} → ${pkg}`);
      }
    }
    expect(missing).toEqual([]);
  });

  // The file list recorded before the move; dist/ is checked by name (chunk names may change, cli.js and main.js stay).
  it.skipIf(!hasRootFile(`${SPEC_DIR}/pack-before.txt`))('AC4: npm pack --dry-run lists the same files as before the move; dist keeps cli.js and main.js', async () => {
    const before = read(`${SPEC_DIR}/pack-before.txt`).split('\n').map((l) => l.trim()).filter(Boolean);
    const cli = process.env.npm_execpath;
    const args = ['pack', '--dry-run', '--json', '--ignore-scripts'];
    const r =
      cli && /\.(c?js|mjs)$/.test(cli)
        ? await execa(process.execPath, [cli, ...args], { cwd: packagePath('.'), reject: false })
        : await execa('npm', args, { cwd: packagePath('.'), reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, String(r.stderr)).toBe(0);
    const files = (JSON.parse(String(r.stdout)) as { files: { path: string }[] }[])[0]?.files.map((f) => f.path) ?? [];
    const rest = (list: string[]): string[] => list.filter((f) => !f.startsWith('dist/')).sort();
    expect(rest(files)).toEqual(rest(before));
    expect(files).toContain('dist/cli.js');
    expect(files).toContain('dist/main.js');
    expect(files.some((f) => f.startsWith('src/commands/') || f.includes('packages/'))).toBe(false);
  });
});
