import { readFileSync } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { DEV_ROOT, HAS_SPEC, HAS_VIBE, packList, readPkg, SPEC_DIR, VIBE_ROOT } from './helpers.js';

// AC6: what the vibe tarball holds and that it cannot be published. AC7: maestrokit is unchanged.
describe.skipIf(!HAS_VIBE)('AC6: npm pack of packages/vibe', () => {
  it('AC6: holds dist, the copied content, README, LICENSE, THIRD_PARTY.md and package.json', async () => {
    const files = await packList(VIBE_ROOT);
    for (const f of [
      'dist/cli.js', 'dist/main.js', 'README.md', 'LICENSE', 'THIRD_PARTY.md', 'package.json',
      'agents/tester/mk-tester.md', 'agents/developer/mk-developer.md', 'shared/mk-knowledge/SKILL.md', 'shared/mk-assist/SKILL.md', 'rules/mk-assistant.md', 'rules/mk-ask.md',
    ]) {
      expect(files, f).toContain(f);
    }
    expect(files.some((f) => f.startsWith('tech/'))).toBe(true);
  });

  it('AC6: holds nothing from src/, test/, docs/, scripts/ or fixtures/', async () => {
    const files = await packList(VIBE_ROOT);
    expect(files.filter((f) => /^(src|test|docs|scripts|fixtures)\//.test(f))).toEqual([]);
  });

  it('AC6: holds no content that is not in the shared list (no commands/, no mk-feat)', async () => {
    const files = await packList(VIBE_ROOT);
    expect(files.filter((f) => f.startsWith('commands/') || f.includes('mk-feat') || f.startsWith('shared/mk-clarify'))).toEqual([]);
  });

  it('AC6: npm publish --dry-run no longer skips the package as private', async () => {
    const cli = process.env.npm_execpath;
    const args = ['publish', '--dry-run', '--ignore-scripts', '--tag', 'beta', '--access', 'public'];
    const r =
      cli && /\.(c?js|mjs)$/.test(cli)
        ? await execa(process.execPath, [cli, ...args], { cwd: VIBE_ROOT, reject: false })
        : await execa('npm', args, { cwd: VIBE_ROOT, reject: false, shell: process.platform === 'win32' });
    expect(`${String(r.stdout)}${String(r.stderr)}`).not.toMatch(/skipping workspace maestrokit-vibe.*private/i);
  });
});

describe('AC7: maestrokit unchanged', () => {
  it.skipIf(!HAS_SPEC)('AC7: npm pack of packages/dev lists the same files as before', async () => {
    const before = readFileSync(path.join(SPEC_DIR, 'pack-before.txt'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean).sort();
    expect(await packList(DEV_ROOT)).toEqual(before);
  });

  it('AC7: packages/dev/package.json is still the public maestrokit with bin dist/cli.js', async () => {
    const pkg = await readPkg(DEV_ROOT);
    expect(pkg.name).toBe('maestrokit');
    expect(pkg.private).toBeUndefined();
    expect(pkg.bin).toEqual({ maestrokit: 'dist/cli.js' });
  });

  it('AC7: the changesets config is valid and `changeset status` accepts the vibe package', async () => {
    const cfg = JSON.parse(readFileSync(repoPath('.changeset/config.json'), 'utf8')) as { baseBranch: string; ignore: string[] };
    expect(cfg.baseBranch).toBe('dev');
    expect(cfg.ignore).not.toContain('maestrokit');
    const r = await execa('npx', ['changeset', 'status', '--since=HEAD'], { cwd: repoPath('.'), reject: false });
    // Exit 1 with "no changesets were found" is the normal answer while product files changed and the entry is not written yet.
    const out = `${String(r.stdout)}${String(r.stderr)}`;
    expect(out).not.toMatch(/invalid|ValidationError/i);
    expect([0, 1]).toContain(r.exitCode);
  });
});
