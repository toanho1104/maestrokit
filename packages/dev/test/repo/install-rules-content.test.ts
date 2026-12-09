// Install rules and hidden skills: content checks (BR1–BR3, BR7–BR9; AC1–AC3, AC7–AC9).
// Keywords per file, never whole sentences.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readmePart } from '../helpers/readme.js';
import { skillMdParts } from '../helpers/skill-md.js';
import { fileAt } from '../helpers/repo-root.js';
import { exists, hasRepoFile, readJson, REPO_ROOT } from '../helpers/temp.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');
const fileExists = (rel: string): Promise<boolean> => exists(fileAt(rel));
const lines = (text: string): string[] => text.split('\n');
const lineWith = (text: string, ...res: RegExp[]): string | undefined => lines(text).find((l) => res.every((re) => re.test(l)));

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const all = lines(text);
  const start = all.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = all.findIndex((l, i) => i > start && l.startsWith('## '));
  return all.slice(start, end === -1 ? undefined : end).join('\n');
}

const MK_RULES = 'rules/mk-rules.md';
const MK_ASK = 'rules/mk-ask.md';
const MK_FEAT = 'commands/mk-feat.md';
const MK_FEAT_FAST = 'commands/mk-feat-fast.md';

/** The seven rules: one `**R<n> ` line each (the existing mk-rules convention). */
const RULE_IDS = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'];
/** The re-read line: after a compaction or when resuming, read status.md (Next:) and the current step's skill again. */
const reReadLine = (text: string): string | undefined =>
  lineWith(text, /compact/i, /resum/i, /status\.md/, /skill/i);

describe('product rules live in rules/ (BR1, AC1)', () => {
  it('AC1: rules/mk-rules.md and rules/mk-ask.md exist', async () => {
    expect(await fileExists(MK_RULES)).toBe(true);
    expect(await fileExists(MK_ASK)).toBe(true);
  });

  it('AC1: shared/mk-rules/ is removed', async () => {
    expect(await fileExists('shared/mk-rules')).toBe(false);
  });

  it('AC1: package.json `files` ships rules/', async () => {
    const files = (await readJson<{ files?: string[] }>(path.join(REPO_ROOT, 'package.json'))).files ?? [];
    expect(files).toContain('rules/');
  });

  it.skipIf(!hasRepoFile('scripts/sync-public.mjs'))('AC1: the public sync allowlist copies rules/', async () => {
    const url = pathToFileURL(fileAt('scripts/sync-public.mjs')).href;
    const mod = (await import(url)) as { PUBLIC_PATHS: string[] };
    // Monorepo layout: rules/ sits in the package, so a folder entry of the allowlist has to cover packages/dev/rules/.
    expect(mod.PUBLIC_PATHS.filter((p) => p.endsWith('/') && 'packages/dev/rules/'.startsWith(p))).toEqual(['packages/dev/']);
  });
});

describe('mk-rules rule (BR2, AC2)', () => {
  it('AC2: frontmatter is only `paths: [".maestrokit/specs/**"]`', async () => {
    const parts = skillMdParts(await read(MK_RULES));
    expect(parts, 'no frontmatter').not.toBeNull();
    expect(parts?.keys).toEqual(['paths']);
    expect(parts?.data.paths).toEqual(['.maestrokit/specs/**']);
  });

  it.each(RULE_IDS)('AC2: rule %s is present', async (id) => {
    expect(lineWith(await read(MK_RULES), new RegExp(`\\*\\*${id} `)), id).toBeDefined();
  });

  it('AC2: a line says: after a compaction or when resuming, read status.md (`Next:`) and the step skill again', async () => {
    const line = reReadLine(await read(MK_RULES));
    expect(line, 'no compaction / resuming + status.md + skill line').toBeDefined();
    expect(line).toContain('Next:');
  });
});

describe('mk-ask rule (BR3, AC3)', () => {
  it('AC3: no `paths` (loads in every session)', async () => {
    const parts = skillMdParts(await read(MK_ASK));
    expect(parts?.keys ?? []).not.toContain('paths');
    expect(await read(MK_ASK)).not.toMatch(/^paths:/m);
  });

  it('AC3: at most 3 non-empty body lines', async () => {
    const text = await read(MK_ASK);
    const body = skillMdParts(text)?.body ?? text;
    const nonEmpty = lines(body).filter((l) => l.trim() !== '');
    expect(nonEmpty.length).toBeGreaterThan(0);
    expect(nonEmpty.length).toBeLessThanOrEqual(3);
  });

  it('AC3: says not to state facts / APIs / code behavior from memory — check the source or ask', async () => {
    const text = await read(MK_ASK);
    expect(text).toMatch(/memory/i);
    expect(text).toMatch(/check the source/i);
    expect(text).toMatch(/\bask\b/i);
  });
});

describe('commands load the rules, re-read step skills (BR7, AC7)', () => {
  it.each([[MK_FEAT], [MK_FEAT_FAST]])('AC7: %s no longer says "Read `.claude/skills/mk-rules" nor "once per flow"', async (rel) => {
    const text = await read(rel);
    expect(text).not.toContain('Read `.claude/skills/mk-rules');
    expect(text).not.toContain('.claude/skills/mk-rules');
    expect(text).not.toMatch(/once per flow/i);
  });

  it('AC7: mk-feat says the rules load from `.claude/rules/` when the flow touches `.maestrokit/specs/`', async () => {
    const line = lineWith(await read(MK_FEAT), /\.claude\/rules\//, /\.maestrokit\/specs\//);
    expect(line, 'no `.claude/rules/` + `.maestrokit/specs/` line').toBeDefined();
    expect(line).toMatch(/load/i);
  });

  it('AC7: mk-feat step 0 creates status.md first', async () => {
    const start = section(await read(MK_FEAT), '0 · Start');
    const line = lineWith(start, /status\.md/, /first/i);
    expect(line, 'no "create status.md first" line in step 0').toBeDefined();
  });

  // Changed for step skills out (BR3): the step skill path is `.maestrokit/steps/<skill>/SKILL.md`.
  it('AC7: mk-feat re-reads each step skill in every new session and after a compaction', async () => {
    const line = lineWith(await read(MK_FEAT), /\.maestrokit\/steps\/<[^>]+>\/SKILL\.md/);
    expect(line, 'no `.maestrokit/steps/<skill>/SKILL.md` line').toBeDefined();
    expect(line).toMatch(/\bread/i);
    expect(line).toMatch(/new session/i);
    expect(line).toMatch(/compact/i);
  });
});

describe('README "What gets installed" (BR8, AC8)', () => {
  it('AC8: names `.claude/rules/`', async () => {
    expect(readmePart(await read('README.md'), 'What gets installed')).toContain('.claude/rules/');
  });

  it('AC8: says installed skills are hidden outside the flow; mk-rules is no longer listed as a skill', async () => {
    const s = readmePart(await read('README.md'), 'What gets installed');
    expect(s, 'no What gets installed section').not.toBe('');
    const skills = lineWith(s, /`\.claude\/skills\/`/);
    expect(skills, 'no `.claude/skills/` line').toBeDefined();
    expect(skills).not.toContain('mk-rules');
    expect(s).toMatch(/hidden|outside (a|the) flow/i);
  });
});

// Private repo only: the public copy leaves `.claude/`, `CLAUDE.md` and `docs/` out.
// Gate re-pointed for the vibe flow: `.claude/commands/feat.md` is deleted; dev-rules stays.
const PRIVATE = hasRepoFile('.claude/rules/dev-rules.md');
// Vibe flow: clarify and plan are gone; the new assist / notes step skills are checked in vibe-flow-content.
const STEP_SKILLS = ['implement', 'knowledge', 'test', 'debug'];
const OTHER_SKILLS = ['cli-ux', 'node-ts', 'npm-release', 'testing-vitest'];

describe.skipIf(!PRIVATE)('internal flow files (BR9, AC9)', () => {
  const DEV_RULES = '.claude/rules/dev-rules.md';

  it('AC9: .claude/skills/dev-rules/ is gone; .claude/rules/dev-rules.md exists', async () => {
    expect(await fileExists('.claude/skills/dev-rules')).toBe(false);
    expect(await fileExists(DEV_RULES)).toBe(true);
  });

  it('AC9: dev-rules frontmatter is `paths: ["docs/dev/specs/**"]`', async () => {
    const parts = skillMdParts(await read(DEV_RULES));
    expect(parts?.data.paths).toEqual(['docs/dev/specs/**']);
  });

  it('AC9: dev-rules has R1–R7 and the re-read line', async () => {
    const text = await read(DEV_RULES);
    for (const id of RULE_IDS) expect(lineWith(text, new RegExp(`\\*\\*${id} `)), id).toBeDefined();
    expect(reReadLine(text), 'no compaction / resuming + status.md + skill line').toBeDefined();
  });

  // Frontmatter as text: some internal skills hold YAML that a strict parser refuses (e.g. `@scope/pkg` in a flow list).
  // Changed for step skills out (BR7): the internal step skills moved to docs/dev/steps/; the stack skills stay in .claude/skills/.
  const frontmatterText = async (name: string): Promise<string> => {
    const rel = STEP_SKILLS.includes(name) ? `docs/dev/steps/${name}/SKILL.md` : `.claude/skills/${name}/SKILL.md`;
    return /^---\n([\s\S]*?)\n---/.exec(await read(rel))?.[1] ?? '';
  };

  it.each(STEP_SKILLS)('AC9: internal step skill %s has disable-model-invocation: true and user-invocable: false', async (name) => {
    const fm = await frontmatterText(name);
    expect(fm).toMatch(/^disable-model-invocation:[ \t]*true[ \t]*$/m);
    expect(fm).toMatch(/^user-invocable:[ \t]*false[ \t]*$/m);
  });

  it.each(OTHER_SKILLS)('AC9: flags only on the step skills — internal skill %s has none', async (name) => {
    const fm = await frontmatterText(name);
    expect(fm).not.toMatch(/^disable-model-invocation:/m);
    expect(fm).not.toMatch(/^user-invocable:/m);
  });

  // Vibe flow: the feat.md / feat-notest.md checks were retired with the internal /feat mirror.

  // Vibe flow: the `## Building` section gives way to `## Flow`; only the old skill path stays forbidden.
  it('AC9: CLAUDE.md does not point to the old `.claude/skills/dev-rules` skill', async () => {
    expect(await read('CLAUDE.md')).not.toContain('.claude/skills/dev-rules');
  });

  it('AC9: CLAUDE.md layout no longer lists mk-rules as a shared skill', async () => {
    expect(lineWith(await read('CLAUDE.md'), /^shared\/<skill>\//, /mk-rules/)).toBeUndefined();
  });
});
