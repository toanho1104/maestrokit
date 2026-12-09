// Next.js core stack skill: frontmatter, size, required content markers, THIRD_PARTY row, README mention, changeset (content checks).
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { changesetPath, fileAt } from '../helpers/repo-root.js';

const SKILL = 'tech/frameworks/nextjs/nextjs-core/SKILL.md';
const read = async (rel: string): Promise<string> => (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const body = (t: string): string => t.replace(/^---\n[\s\S]*?\n---\n?/, '');
const lineCount = (t: string): number => t.replace(/\n$/, '').split('\n').length;

describe('AC1: nextjs-core frontmatter and size', () => {
  it('AC1: name, kind core, tier 2, version 1.0.0, a one-line description', async () => {
    const fm = frontmatter(await read(SKILL));
    expect(fm).toMatch(/^name: nextjs-core$/m);
    expect(fm).toMatch(/^kind: core$/m);
    expect(fm).toMatch(/^tier: 2$/m);
    expect(fm).toMatch(/^version: 1\.0\.0$/m);
    expect(fm).toMatch(/^description: \S.*$/m);
  });

  it('AC1: detect on the package.json dependency next, frameworks [nextjs], libraries [next]', async () => {
    const fm = frontmatter(await read(SKILL));
    expect(fm).toMatch(/^detect:\n\s+- \{ manifest: package\.json, dependency: next \}$/m);
    expect(fm).toMatch(/^frameworks: \[nextjs\]$/m);
    expect(fm).toMatch(/^libraries: \[next\]$/m);
  });

  it('AC1: inspired_by names the Next.js documentation with its licence', async () => {
    const line = /^inspired_by:.*$/m.exec(frontmatter(await read(SKILL)))?.[0] ?? '';
    expect(line).toMatch(/nextjs\.org\/docs/);
    expect(line).toMatch(/MIT/);
  });

  it('AC1: at most 55 lines', async () => {
    expect(lineCount(await read(SKILL))).toBeLessThanOrEqual(55);
  });
});

describe('AC2: nextjs-core body', () => {
  it('AC2: a "Project first" line, rule ids NX-01 and up', async () => {
    const b = body(await read(SKILL));
    expect(b).toMatch(/\*\*Project first\.?\*\*/);
    expect(b).toContain('NX-01');
    expect(b).toContain('NX-02');
    expect(b).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });

  it('AC2: NX-01 sends the agent to the installed version\'s docs first (bundled llms.txt on 16.2+, the .md page on older)', async () => {
    const t = await read(SKILL);
    const nx01 = t.split('\n').filter((l) => l.includes('NX-01')).join('\n');
    expect(nx01).toContain('node_modules/next/dist/docs/llms.txt');
    expect(nx01).toMatch(/16\.2/);
    expect(nx01).toMatch(/\.md/);
    expect(nx01).toMatch(/nextjs\.org\/docs/);
    expect(nx01).toMatch(/deprecat/i);
    expect(nx01).toMatch(/memory|out of date/i);
    expect(nx01).toMatch(/Learn more/);
  });

  it('AC2: App Router rules, with a Pages Router project following the pages/ docs', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/App Router/);
    expect(t).toMatch(/Pages Router/);
    expect(t).toMatch(/pages\//);
  });

  it('AC2: server / client boundary: Server Components by default, "use client" on interactive files, serialized props', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/Server Components?/);
    expect(t).toContain('"use client"');
    expect(t).toMatch(/serializ/i);
  });

  it('AC2: safety rules: NEXT_PUBLIC_ is bundled for the browser, server-only, Server Actions re-check auth', async () => {
    const t = await read(SKILL);
    expect(t).toContain('NEXT_PUBLIC_');
    expect(t).toContain('server-only');
    expect(t).toMatch(/Server Actions?/);
    expect(t).toMatch(/authenticat|authoriz/i);
    expect(t).toMatch(/direct POST|reachable/i);
  });

  it('AC2: caching per cacheComponents, errors, screen states, built-ins', async () => {
    const t = await read(SKILL);
    expect(t).toContain('cacheComponents');
    expect(t).toMatch(/error\.js/);
    expect(t).toContain('notFound()');
    expect(t).toMatch(/loading[^\n]*empty[^\n]*error|loading ≠ empty ≠ error/i);
    for (const b of ['next/image', 'next/font', 'next/link', 'Metadata']) expect(t, b).toContain(b);
  });

  it('AC2: a "Quick checks before handoff" list with at least 5 items, incl. secrets, Server Action checks and the build', async () => {
    const t = await read(SKILL);
    const m = /^#{2,3} Quick checks before handoff\s*\n([\s\S]*?)(?=\n#{1,3} |(?![\s\S]))/m.exec(t);
    expect(m, 'section').not.toBeNull();
    const items = (m?.[1] ?? '').split('\n').filter((l) => /^\s*[-*\d]/.test(l));
    expect(items.length).toBeGreaterThanOrEqual(5);
    const list = items.join('\n');
    expect(list).toMatch(/NEXT_PUBLIC_/);
    expect(list).toMatch(/Server Action/);
    expect(list).toMatch(/build/i);
  });
});

describe('AC5: THIRD_PARTY, README and changeset', () => {
  it('AC5: THIRD_PARTY has a row for the Next.js documentation (MIT, Vercel, Inc.) → nextjs-core', async () => {
    const row = (await read('THIRD_PARTY.md')).split('\n').find((l) => /Next\.js/.test(l) && l.startsWith('|')) ?? '';
    expect(row).not.toBe('');
    expect(row).toMatch(/MIT/);
    expect(row).toMatch(/Vercel, Inc\./);
    expect(row).toContain('nextjs-core');
  });

  it('AC5: README stack lines mention Next.js (App Router, core skill only) and the installed list gains `Next.js: ts-core, nextjs-core`', async () => {
    const t = await read('README.md');
    expect(t).toMatch(/Next\.js[^\n]*App Router|App Router[^\n]*Next\.js/);
    expect(t).toContain('Next.js: ts-core, nextjs-core');
  });

  it('AC5: a minor changeset for maestrokit names Next.js in plain text, no internal ids', async () => {
    const t = await readFile(changesetPath('nextjs-core.md'), 'utf8');
    expect(t).toMatch(/['"]?maestrokit['"]?:\s*minor/);
    expect(t).toMatch(/Next\.js/);
    expect(t).toContain('nextjs-core');
    expect(t).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
