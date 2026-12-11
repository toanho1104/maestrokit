import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { hasRootFile, repoPath } from '../helpers/repo-root.js';
import { HAS_VIBE, packList, readPkg, VIBE_ROOT } from './helpers.js';

// First vibe release: manifest, changeset, README, publish script and checklist (AC1, AC2, AC6, AC7, AC8). Skipped without packages/vibe.
const read = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const vibe = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
const PRIVATE_REPO = hasRootFile('docs/dev/release/publish-beta.sh');
const INTERNAL_ID = /\b[DPQ]\d{2,3}\b/;

describe.skipIf(!HAS_VIBE)('AC1: packages/vibe/package.json is publishable', () => {
  it('AC1: not private, released as 0.1.0-beta.4, public access', async () => {
    const pkg = await readPkg(VIBE_ROOT);
    expect(pkg.private).toBeUndefined();
    expect(pkg.version).toBe('0.1.0-beta.4');
    expect((pkg.publishConfig as { access?: string } | undefined)?.access).toBe('public');
  });

  it('AC1: a real description (Claude Code, building an app by chatting, tester, knowledge tree)', async () => {
    const d = String((await readPkg(VIBE_ROOT)).description);
    expect(d).not.toMatch(/not released yet/i);
    expect(d).toMatch(/Claude Code/);
    expect(d).toMatch(/chat/i);
    expect(d).toMatch(/tester/i);
    expect(d).toMatch(/knowledge tree/i);
  });

  it('AC1: keywords is a non-empty list of strings', async () => {
    const k = (await readPkg(VIBE_ROOT)).keywords;
    expect(Array.isArray(k)).toBe(true);
    expect((k as unknown[]).length).toBeGreaterThanOrEqual(3);
    for (const w of k as unknown[]) expect(typeof w).toBe('string');
  });

  it('AC1: npm pack lists dist, agents, hooks, shared, rules, tech, README, LICENSE, THIRD_PARTY and nothing from src, scripts or tests', async () => {
    const files = await packList(VIBE_ROOT);
    for (const dir of ['dist/', 'agents/', 'hooks/', 'shared/', 'rules/', 'tech/']) expect(files.some((f) => f.startsWith(dir)), dir).toBe(true);
    for (const f of ['README.md', 'LICENSE', 'THIRD_PARTY.md']) expect(files, f).toContain(f);
    expect(files.filter((f) => /^(src|scripts|test|tests|fixtures|docs)\//.test(f))).toEqual([]);
  });
});

describe.skipIf(!HAS_VIBE || !PRIVATE_REPO)('AC2: the first-beta changeset (released: kept under .changeset/pre/)', () => {
  const FILE = '.changeset/pre/vibe-first-beta.md';
  it('AC2: names only maestrokit-vibe, a minor bump, with a plain summary and no internal ids', () => {
    expect(existsSync(repoPath(FILE))).toBe(true);
    const t = read(repoPath(FILE));
    const front = /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
    expect(front).toMatch(/^["']?maestrokit-vibe["']?:\s*minor$/m);
    expect(front.split('\n').filter((l) => l.trim() !== '')).toHaveLength(1);
    expect(t.replace(/^---[\s\S]*?---/, '').trim().length).toBeGreaterThan(40);
    expect(t).not.toMatch(INTERNAL_ID);
  });

  it('AC2: the vibe CHANGELOG lists 0.1.0-beta.0 with the changeset text', () => {
    const log = read(vibe('CHANGELOG.md'));
    expect(log).toMatch(/^## 0\.1\.0-beta\.0$/m);
    expect(log).toMatch(/### Minor Changes/);
    const summary = read(repoPath(FILE)).replace(/^---[\s\S]*?---\s*/, '').trim();
    expect(log).toContain(summary);
    expect(log).not.toMatch(INTERNAL_ID);
  });

  it('AC2: pre mode stays `beta` and no maestrokit changeset was edited into the vibe one', () => {
    expect(JSON.parse(read(repoPath('.changeset/pre.json'))) as { tag: string }).toMatchObject({ tag: 'beta' });
    expect(read(repoPath(FILE))).not.toMatch(/^["']?maestrokit["']?:/m);
  });
});

describe.skipIf(!PRIVATE_REPO)('AC6: publish-vibe-beta.sh', () => {
  const REL = 'docs/dev/release/publish-vibe-beta.sh';
  it('AC6: exists and passes bash -n', async () => {
    expect(existsSync(repoPath(REL))).toBe(true);
    const r = await execa('bash', ['-n', repoPath(REL)], { reject: false });
    expect(r.exitCode, String(r.stderr)).toBe(0);
  });

  it('AC6: mirrors the maestrokit script for maestrokit-vibe: tag, version, shipped-file guard, root build and test, dry run, publish, checks', () => {
    const t = read(repoPath(REL));
    expect(t).toMatch(/^set -euo pipefail$/m);
    expect(t).toContain('EXPECTED=');
    expect(t).toContain('maestrokit-vibe@$EXPECTED');
    expect(t).toContain('packages/vibe/package.json');
    expect(t).toMatch(/git diff --quiet[^\n]*maestrokit-vibe@\$EXPECTED/);
    expect(t).toMatch(/npm ci/);
    expect(t).toMatch(/npm run build/);
    expect(t).toMatch(/npm test/);
    expect(t).toContain('npm publish --tag beta --access public --dry-run');
    expect(t).toMatch(/read -r -p/);
    expect(t).toMatch(/npm publish --tag beta --access public\s*$/m);
    expect(t).toContain('npm view maestrokit-vibe dist-tags');
    expect(t).toContain('npx -y "maestrokit-vibe@$EXPECTED" --version');
  });

  it('AC6: publish-beta.sh is unchanged: still the maestrokit script, no vibe', () => {
    const t = read(repoPath('docs/dev/release/publish-beta.sh'));
    expect(t).toContain('npm view maestrokit dist-tags');
    expect(t).toContain('refs/tags/v$EXPECTED');
    expect(t).not.toMatch(/vibe/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC7: the vibe README', () => {
  const text = (): string => read(vibe('README.md'));
  const section = (title: string): string => {
    const lines = text().split('\n');
    const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
    if (start < 0) return '';
    const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
    return lines.slice(start, end < 0 ? undefined : end).join('\n');
  };

  it('AC7: at most 120 lines; a title, a one-line pitch and a status line before the first section', () => {
    const t = text();
    expect(t.replace(/\n$/, '').split('\n').length).toBeLessThanOrEqual(120);
    const head = t.slice(0, t.indexOf('\n## '));
    expect(head).toMatch(/^# maestrokit-vibe$/m);
    expect(head).toMatch(/^> .{20,}$/m);
    expect(head).toMatch(/^\*\*Status:\*\*.*beta/m);
    expect(t).not.toMatch(/not released yet/i);
  });

  it('AC7: "Why maestrokit-vibe" has at least 5 bullets, the tester first', () => {
    const s = section('Why maestrokit-vibe');
    const bullets = s.split('\n').filter((l) => l.startsWith('- '));
    expect(bullets.length).toBeGreaterThanOrEqual(5);
    expect(bullets[0]).toMatch(/tester/i);
    const all = s.toLowerCase();
    expect(all).toMatch(/hook/);
    expect(all).toMatch(/restore point/);
    expect(all).toMatch(/knowledge tree/);
    expect(all).toMatch(/plain words|never guess/);
    expect(all).toMatch(/read code/);
  });

  it('AC7: "Quick start" opens with the Check first table (Node 22.12, Git, Claude Code only, stacks, not yet)', () => {
    const s = section('Quick start');
    expect(s).toMatch(/Check first/);
    expect(s.indexOf('Check first')).toBeLessThan(s.indexOf('npx maestrokit-vibe@beta init'));
    const table = s.split('\n').filter((l) => l.startsWith('|')).join('\n');
    expect(table).toMatch(/Node\.js 22\.12/);
    expect(table).toContain('nodejs.org');
    expect(table).toMatch(/Git/);
    expect(table).toMatch(/Claude Code/);
    expect(table).toMatch(/React Native/);
    expect(table).toMatch(/Flutter/);
    expect(table).toMatch(/Next\.js/);
    expect(table).toMatch(/Not yet/i);
    expect(table).toMatch(/monorepo/i);
  });

  it('AC7: covers the quick start, a part, quick fixes, go back, where things live, requirements, built-with link, license', () => {
    const t = text();
    expect(t).toContain('npx maestrokit-vibe@beta init');
    expect(t).toMatch(/empty folder/i);
    expect(t).toMatch(/Claude Code/);
    expect(t).toMatch(/quick fix/i);
    expect(t).toMatch(/go back/i);
    expect(t).toContain('.maestrokit/');
    expect(t).toMatch(/Expo Go/);
    expect(t).toMatch(/Built with maestrokit|built with maestrokit/);
    expect(t).toContain('https://github.com/toanho1104/maestrokit');
    expect(t).toMatch(/MIT/);
    expect(t).toMatch(/drift/i);
  });

  it('AC7: every init command carries @beta (the package is published to the beta tag only)', () => {
    const t = text();
    expect(t.match(/npx maestrokit-vibe(?!@beta)\b[^\n]*\binit\b/g) ?? []).toEqual([]);
    expect(t.match(/npx maestrokit-vibe@beta init/g)?.length ?? 0).toBeGreaterThan(0);
  });

  it('AC7: "where things live" names .maestrokit/hooks/ and does not say .claude/ holds the hooks', () => {
    const t = text();
    expect(t).toContain('.maestrokit/hooks/');
    expect(t).not.toMatch(/\.claude\/[^.\n]*\bhooks\b/);
    expect(t).not.toMatch(/`\.claude\/` holds[^\n]*hooks/);
  });

  it('AC7: no internal ids and no docs/dev paths', () => {
    const t = text();
    expect(t).not.toMatch(INTERNAL_ID);
    expect(t).not.toMatch(/docs\/dev/);
  });
});

describe.skipIf(!PRIVATE_REPO)('AC8: the manual checklist', () => {
  const REL = 'docs/dev/release/vibe-checklist.md';
  it('AC8: exists with the release order, manual checks, the measured run table and the follow-up', () => {
    expect(existsSync(repoPath(REL))).toBe(true);
    const t = read(repoPath(REL));
    expect(t).toMatch(/beta\.3/);
    expect(t).toMatch(/dry-run/);
    expect(t).toContain('publish-vibe-beta.sh');
    expect(t).toMatch(/Expo Go/);
    expect(t).toMatch(/go back/i);
    expect(t).toMatch(/Stop guard/i);
    expect(t).toMatch(/edit guard/i);
    expect(t).toMatch(/uninstall/i);
    expect(t).toMatch(/\/cost/);
    expect(t.match(/npx maestrokit-vibe(?!@beta)\b[^\n]*\binit\b/g) ?? []).toEqual([]);
    expect(t).toContain('npx maestrokit-vibe@beta init');
    expect(t).toMatch(/NEEDS-CONFIRMATION/);
    expect(t.split('\n').filter((l) => l.startsWith('|')).length).toBeGreaterThanOrEqual(3);
    expect(t).toMatch(/README/);
  });
});
