import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { builtinModules } from 'node:module';
import { DEV_ROOT, HAS_VIBE, readPkg, VIBE_ROOT } from './helpers.js';

// AC3: the files of packages/vibe.
const at = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));

describe.skipIf(!HAS_VIBE)('AC3: packages/vibe layout', () => {
  it('AC3: package.json = name, publishable, bin, engines of maestrokit, files list', async () => {
    const pkg = await readPkg(VIBE_ROOT);
    const dev = await readPkg(DEV_ROOT);
    expect(pkg.name).toBe('maestrokit-vibe');
    expect(pkg.private).toBeUndefined();
    expect(pkg.bin).toEqual({ 'maestrokit-vibe': 'dist/cli.js' });
    expect(pkg.engines).toEqual(dev.engines);
    expect(pkg.type).toBe('module');
    const files = pkg.files as string[];
    for (const f of ['dist/', 'agents/', 'shared/', 'rules/', 'tech/', 'README.md', 'LICENSE', 'THIRD_PARTY.md']) {
      expect(files, f).toContain(f);
    }
  });

  it('AC3: the source, config and README files exist', () => {
    for (const f of ['src/cli.ts', 'src/main.ts', 'src/edition.ts', 'tsup.config.ts', 'tsconfig.json', 'README.md', 'shared-content.json']) {
      expect(existsSync(at(f)), f).toBe(true);
    }
  });

  it('AC3: edition.ts names the vibe edition: Claude Code and Codex, no start or learn command', () => {
    const src = readFileSync(at('src/edition.ts'), 'utf8');
    expect(src).toMatch(/name:\s*'maestrokit-vibe'/);
    expect(src).toMatch(/startCommand:\s*null/);
    expect(src).toMatch(/learnCommand:\s*null/);
    expect(src).toMatch(/agents:\s*\[\s*'claude'\s*,\s*'codex'\s*\]/);
  });

  it('AC3: README.md exists and no longer says it is not released yet (its content is checked in release.test.ts)', () => {
    expect(readFileSync(at('README.md'), 'utf8').toLowerCase()).not.toContain('not released yet');
  });

  it('AC3: dependencies cover every bare import of the built bundle', async () => {
    const pkg = await readPkg(VIBE_ROOT);
    const deps = Object.keys(pkg.dependencies ?? {});
    const bundle = readFileSync(at('dist/main.js'), 'utf8');
    const imported = new Set<string>();
    for (const m of bundle.matchAll(/(?:from|import)\s*\(?\s*["']([^"'.][^"']*)["']/g)) {
      const spec = m[1] ?? '';
      if (spec.startsWith('node:') || builtinModules.includes(spec)) continue;
      imported.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : (spec.split('/')[0] ?? spec));
    }
    expect(imported.size).toBeGreaterThan(0);
    expect([...imported].filter((s) => !deps.includes(s))).toEqual([]);
    expect(deps).not.toContain('@maestrokit/core');
  });
});
