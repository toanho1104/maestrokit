import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { frontmatterOf, sourceRoleFiles } from '../helpers/content.js';
import { hasRepoFile, REPO_ROOT } from '../helpers/temp.js';

// p26 tester model: `testerModel` in .maestrokit/config.yml reaches mk-tester through the Agent call's `model`.
const read = async (rel: string): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');

/** Frontmatter field value (trimmed, quotes removed) or undefined. */
function field(text: string, key: string): string | undefined {
  const fm = frontmatterOf(text) ?? '';
  const m = new RegExp(`^${key}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(fm);
  return m?.[1]?.replace(/^["']|["']$/g, '');
}

/** The `- **Tester…**` bullet(s) of a flow command, with their continuation lines, up to the next other `- **` bullet. */
function testerBullet(text: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith('- **Tester'));
  if (start === -1) throw new Error('no "- **Tester" bullet');
  const end = lines.findIndex((l, i) => i > start && l.startsWith('- **') && !l.startsWith('- **Tester'));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

/** The fenced block under `## status.md template`. */
function statusTemplate(text: string): string {
  const m = /## status\.md template\n```[^\n]*\n([\s\S]*?)\n```/.exec(text);
  if (!m) throw new Error('no status.md template block');
  return m[1] ?? '';
}

const linesWith = (text: string, re: RegExp): string[] => text.split('\n').filter((l) => re.test(l));

/** Shared checks on the tester-model rule of a flow command (product mk-feat.md or internal feat.md). */
function checkRule(bullet: string, source: RegExp): void {
  expect(bullet).toMatch(source);
  // the Agent call's `model` parameter
  expect(bullet).toMatch(/Agent/);
  expect(bullet).toMatch(/`model`/);
  // `inherit` means: start without a model
  expect(linesWith(bullet, /inherit/).some((l) => /\b(no|without)\b[^\n]*`?model`?/i.test(l))).toBe(true);
  // fallbacks: a full model ID, and an agent tool with no model option
  expect(bullet).toMatch(/full model ID/i);
  expect(bullet).toMatch(/\b(no|without)\b[^\n]*model option/i);
}

const MK_TESTER = 'agents/tester/mk-tester.md';
const MK_FEAT = 'commands/mk-feat.md';

describe('mk-tester.md model (p26 BR2)', () => {
  it('AC2: frontmatter has `model: inherit`', async () => {
    expect(field(await read(MK_TESTER), 'model')).toBe('inherit');
  });

  it('AC2: frontmatter `tools` is unchanged', async () => {
    expect(field(await read(MK_TESTER), 'tools')).toBe('Read, Write, Edit, Bash, Grep, Glob');
  });

  it('AC2: no shipped agent file names a model other than inherit', async () => {
    for (const rel of await sourceRoleFiles()) {
      const model = field(await read(rel), 'model');
      expect([undefined, 'inherit'], rel).toContain(model);
    }
  });
});

describe('mk-feat.md tester model rule (p26 BR3)', () => {
  it('AC3: the Tester rule names `testerModel` in `.maestrokit/config.yml`', async () => {
    const bullet = testerBullet(await read(MK_FEAT));
    expect(bullet).toMatch(/`testerModel`/);
    expect(bullet).toMatch(/\.maestrokit\/config\.yml/);
  });

  it('AC3: the Tester rule passes the value as the Agent call `model`, inherit = no model, with the full-ID / no-option fallback', async () => {
    checkRule(testerBullet(await read(MK_FEAT)), /testerModel/);
  });

  it('AC3: the Tester rule names the aliases it passes (sonnet, opus, haiku, fable)', async () => {
    const bullet = testerBullet(await read(MK_FEAT));
    for (const alias of ['sonnet', 'opus', 'haiku', 'fable']) expect(bullet).toMatch(new RegExp(`\\b${alias}\\b`));
  });

  it('AC3: mk-feat-notest.md is unaffected (no testerModel)', async () => {
    expect(await read('commands/mk-feat-notest.md')).not.toMatch(/testerModel/);
  });
});

describe('mk-feat.md status.md Tester model (p26 BR4)', () => {
  it('AC4: the status.md template has a `Tester model:` line', async () => {
    expect(statusTemplate(await read(MK_FEAT))).toMatch(/^Tester model:/m);
  });

  it('AC4: the rule reads the value once, notes it in status.md and reuses it after resume', async () => {
    const bullet = testerBullet(await read(MK_FEAT));
    expect(bullet).toMatch(/\b(once|first (tester )?start)\b/i);
    expect(bullet).toMatch(/Tester model:/);
    expect(bullet).toMatch(/status\.md/);
    expect(bullet).toMatch(/resum/i);
  });
});

describe('README and overview name testerModel (p26 BR5)', () => {
  // docs/ is not in the public copy
  it.each(['README.md', 'docs/overview.md'].filter((rel) => hasRepoFile(rel)))('AC5: %s names `testerModel` with its default `inherit`', async (rel) => {
    expect(linesWith(await read(rel), /testerModel/).some((l) => /\binherit\b/.test(l))).toBe(true);
  });

  it('AC5: README says CLAUDE_CODE_SUBAGENT_MODEL_FORCE overrides it', async () => {
    expect(linesWith(await read('README.md'), /testerModel/).some((l) => /CLAUDE_CODE_SUBAGENT_MODEL_FORCE/.test(l))).toBe(true);
  });
});

// Internal copies (private repo only; the public copy leaves `.claude/` and `docs/dev/` out).
const TESTER = '.claude/agents/tester.md';
const FEAT = '.claude/commands/feat.md';
const DEV_README = 'docs/dev/README.md';

describe('internal /feat tester model (p26 BR6)', () => {
  it.skipIf(!hasRepoFile(TESTER))('AC6: .claude/agents/tester.md has `model: inherit`', async () => {
    expect(field(await read(TESTER), 'model')).toBe('inherit');
  });

  it.skipIf(!hasRepoFile(DEV_README))('AC6: docs/dev/README.md has the line `Tester model: inherit`', async () => {
    expect(await read(DEV_README)).toMatch(/Tester model:\**`?[ \t]*`?inherit\b/);
  });

  it.skipIf(!hasRepoFile(FEAT))('AC6: /feat reads the tester model from docs/dev/README.md with the same rule', async () => {
    checkRule(testerBullet(await read(FEAT)), /docs\/dev\/README\.md/);
  });

  it.skipIf(!hasRepoFile(FEAT))('AC6: /feat reads it once, notes it in status.md, and its template has `Tester model:`', async () => {
    const text = await read(FEAT);
    const bullet = testerBullet(text);
    expect(bullet).toMatch(/\b(once|first (tester )?start)\b/i);
    expect(bullet).toMatch(/Tester model:/);
    expect(bullet).toMatch(/resum/i);
    expect(statusTemplate(text)).toMatch(/^Tester model:/m);
  });
});
