// Vibe flow for this repo: the internal /feat and /fix mirror is replaced by the run (assistant + developer and
// tester subagents). Private repo only — the public copy leaves `.claude/`, `CLAUDE.md` and `docs/` out.
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { frontmatterOf } from '../helpers/content.js';
import { fileAt, WORKSPACE_ROOT } from '../helpers/repo-root.js';
import { hasRepoFile, makeTempDir, removeDir } from '../helpers/temp.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');
/** Missing file → '' so an assertion (not ENOENT) reports it. */
const readOrEmpty = (rel: string): Promise<string> => read(rel).catch(() => '');
const lines = (text: string): string[] => text.split('\n');
const lineWith = (text: string, ...res: RegExp[]): string | undefined => lines(text).find((l) => res.every((r) => r.test(l)));

/** Frontmatter field value (trimmed, quotes removed) or undefined. */
function field(text: string, key: string): string | undefined {
  const fm = frontmatterOf(text) ?? '';
  const m = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(fm);
  return m?.[1]?.trim().replace(/^["']|["']$/g, '');
}

/** Body lines of a `## <name>` section (heading excluded, trailing blank lines trimmed). */
function sectionLines(text: string, name: string): string[] | undefined {
  const all = lines(text);
  const start = all.findIndex((l) => new RegExp(`^## ${name}\\b`).test(l));
  if (start < 0) return undefined;
  const rest = all.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  const body = end < 0 ? rest : rest.slice(0, end);
  while (body.length > 0 && body[body.length - 1]?.trim() === '') body.pop();
  return body;
}

/** A typed internal command (`/feat`, `/feat-notest`, `/fix`, `/fix-notest`), not `/mk-feat` or a `fix/…` branch. */
const OLD_COMMAND = /(^|[\s`(|])\/(feat|fix)(-notest)?\b/;

const PRIVATE = hasRepoFile('.claude/rules/dev-rules.md');

const CLAUDE_MD = 'CLAUDE.md';
const DEV_README = 'docs/dev/README.md';
const TESTER = '.claude/agents/tester.md';
const DEVELOPER = '.claude/agents/developer.md';
const ASSIST = 'docs/dev/steps/assist/SKILL.md';
const NOTES = 'docs/dev/steps/notes/SKILL.md';

describe.skipIf(!PRIVATE)('internal commands (AC1)', () => {
  it.each(['feat', 'feat-notest', 'fix', 'fix-notest'])('AC1: .claude/commands/%s.md is gone', (name) => {
    expect(hasRepoFile(`.claude/commands/${name}.md`)).toBe(false);
  });

  it('AC1: .claude/commands/learn-shallow.md and learn-deep.md stay', () => {
    expect(hasRepoFile('.claude/commands/learn-shallow.md')).toBe(true);
    expect(hasRepoFile('.claude/commands/learn-deep.md')).toBe(true);
  });
});

describe.skipIf(!PRIVATE)('internal step skills (AC2)', () => {
  it.each([[ASSIST, 'assist'], [NOTES, 'notes']])('AC2: %s exists with name, description and both hidden flags', async (rel, name) => {
    expect(hasRepoFile(rel), rel).toBe(true);
    const text = await readOrEmpty(rel);
    expect(field(text, 'name')).toBe(name);
    expect(field(text, 'description') ?? '').not.toBe('');
    expect(field(text, 'disable-model-invocation')).toBe('true');
    expect(field(text, 'user-invocable')).toBe('false');
  });

  it('AC2: steps/clarify and steps/plan are gone; debug, implement, knowledge, test stay', () => {
    expect(hasRepoFile('docs/dev/steps/clarify'), 'clarify').toBe(false);
    expect(hasRepoFile('docs/dev/steps/plan'), 'plan').toBe(false);
    for (const name of ['debug', 'implement', 'knowledge', 'test']) expect(hasRepoFile(`docs/dev/steps/${name}/SKILL.md`), name).toBe(true);
  });

  it('AC2: assist names the tiers T0/T1/T2, the depth ladder B1–B4 and the spec.md template', async () => {
    const text = await readOrEmpty(ASSIST);
    for (const id of ['T0', 'T1', 'T2', 'B1', 'B2', 'B3', 'B4']) expect(text, id).toMatch(new RegExp(`\\b${id}\\b`));
    expect(lineWith(text, /spec\.md/, /template/i), 'no spec.md template line').toBeDefined();
  });

  it('AC2: notes names the caps (index ≤ 40, topic ≤ 60) and "update in place"', async () => {
    const text = await readOrEmpty(NOTES);
    expect(lineWith(text, /index/i, /\b40\b/), 'no index ≤ 40 line').toBeDefined();
    expect(lineWith(text, /topic/i, /\b60\b/), 'no topic ≤ 60 line').toBeDefined();
    expect(text).toMatch(/update in place/i);
  });
});

describe.skipIf(!PRIVATE)('developer agent (AC3)', () => {
  it('AC3: .claude/agents/developer.md exists with `model: sonnet`', async () => {
    expect(hasRepoFile(DEVELOPER)).toBe(true);
    expect(field(await readOrEmpty(DEVELOPER), 'model')).toBe('sonnet');
  });

  it('AC3: reads spec.md, the implement step skill, node-ts and cli-ux', async () => {
    const text = await readOrEmpty(DEVELOPER);
    for (const s of ['spec.md', 'docs/dev/steps/implement/SKILL.md', 'node-ts', 'cli-ux']) expect(text, s).toContain(s);
  });

  it('AC3: never edits tests and raises `TEST-DISPUTE` instead', async () => {
    const text = await readOrEmpty(DEVELOPER);
    expect(text).toContain('TEST-DISPUTE');
    expect(lineWith(text, /\b(never|not|don't)\b/i, /\btests?\b/i, /\bedit/i), 'no "never edit tests" line').toBeDefined();
  });
});

describe.skipIf(!PRIVATE)('tester agent (AC4)', () => {
  it('AC4: .claude/agents/tester.md has `model: sonnet`', async () => {
    expect(field(await read(TESTER), 'model')).toBe('sonnet');
  });

  it('AC4: still reads the test step skill and testing-vitest, and reads spec.md', async () => {
    const text = await read(TESTER);
    for (const s of ['docs/dev/steps/test/SKILL.md', 'testing-vitest', 'spec.md']) expect(text, s).toContain(s);
  });

  it('AC4: names no requirements.md, plan.md or bug.md', async () => {
    const text = await read(TESTER);
    for (const s of ['requirements.md', 'plan.md', 'bug.md']) expect(text, s).not.toContain(s);
  });
});

describe.skipIf(!PRIVATE)('CLAUDE.md flow section (AC5)', () => {
  it('AC5: has a `## Flow` section of ≤ 20 lines', async () => {
    const body = sectionLines(await read(CLAUDE_MD), 'Flow');
    expect(body, 'no ## Flow section').toBeDefined();
    expect(body?.length ?? 0).toBeGreaterThan(0);
    expect(body?.length ?? 99).toBeLessThanOrEqual(20);
  });

  it('AC5: Flow names T0/T1/T2, the go-words, the developer and tester agents and the assist skill', async () => {
    const flow = (sectionLines(await read(CLAUDE_MD), 'Flow') ?? []).join('\n');
    for (const s of ['T0', 'T1', 'T2', 'thực hiện', 'làm đi', 'làm luôn', 'docs/dev/steps/assist/SKILL.md']) expect(flow, s).toContain(s);
    expect(flow, 'developer agent').toMatch(/\bdeveloper\b/i);
    expect(flow, 'tester agent').toMatch(/\btester\b/i);
  });

  it('AC5: CLAUDE.md names no /feat or /fix command and no "mirrored in the internal copy" line', async () => {
    const text = await read(CLAUDE_MD);
    expect(lines(text).filter((l) => OLD_COMMAND.test(l))).toEqual([]);
    expect(text).not.toMatch(/mirrored in the internal copy/i);
  });
});

describe.skipIf(!PRIVATE)('docs/dev/README.md (AC6)', () => {
  it('AC6: describes the run (C0–C5) and spec.md', async () => {
    const text = await read(DEV_README);
    for (const id of ['C0', 'C1', 'C2', 'C3', 'C5']) expect(text, id).toMatch(new RegExp(`\\b${id}\\b`));
    expect(text).toContain('spec.md');
  });

  it('AC6: lists /learn-shallow, /learn-deep and docs/dev/steps/', async () => {
    const text = await read(DEV_README);
    for (const s of ['/learn-shallow', '/learn-deep', 'docs/dev/steps/']) expect(text, s).toContain(s);
  });

  it('AC6: no /feat or /fix rows and no `Tester model:` line', async () => {
    const text = await read(DEV_README);
    expect(lines(text).filter((l) => OLD_COMMAND.test(l))).toEqual([]);
    expect(text).not.toMatch(/Tester model:/);
  });
});

// AC7: check_docs.py also checks the notes/ folder next to the brainstorm folder it is given.
const CHECK_DOCS = fileAt('docs/brainstorm/check_docs.py');
const HAS_PYTHON = spawnSync('python3', ['--version']).status === 0;

describe.skipIf(!hasRepoFile('docs/brainstorm/check_docs.py') || !HAS_PYTHON)('check_docs.py notes caps (AC7)', () => {
  let dir = '';
  const nLines = (n: number): string => `${Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')}\n`;
  const writeNotes = async (index: number | null, topics: Record<string, number> = {}): Promise<void> => {
    if (index === null && Object.keys(topics).length === 0) return;
    await mkdir(path.join(dir, 'notes', 'topics'), { recursive: true });
    if (index !== null) await writeFile(path.join(dir, 'notes', 'index.md'), nLines(index));
    for (const [name, n] of Object.entries(topics)) await writeFile(path.join(dir, 'notes', 'topics', name), nLines(n));
  };
  const check = (): { status: number | null; out: string } => {
    const r = spawnSync('python3', [CHECK_DOCS, path.join(dir, 'brainstorm')], { cwd: WORKSPACE_ROOT, encoding: 'utf8' });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };

  beforeEach(async () => {
    dir = await makeTempDir('mk-notes-');
    await mkdir(path.join(dir, 'brainstorm'));
    await writeFile(
      path.join(dir, 'brainstorm', 'decisions.md'),
      '# Decisions\n\n| ID | Date | Decision | Source |\n|---|---|---|---|\n| D1 | 12-08 | A decision | test |\n',
    );
  });

  afterEach(async () => {
    await removeDir(dir);
  });

  it('AC7: index.md over 40 lines is a problem', async () => {
    await writeNotes(41);
    const r = check();
    expect(r.status, r.out).toBe(1);
    expect(r.out).toMatch(/index\.md/);
  });

  it('AC7: a topics/*.md over 60 lines is a problem', async () => {
    await writeNotes(10, { 'long.md': 61 });
    const r = check();
    expect(r.status, r.out).toBe(1);
    expect(r.out).toMatch(/long\.md/);
  });

  it('AC7: index.md at 40 lines and a topic at 60 lines are fine', async () => {
    await writeNotes(40, { 'ok.md': 60 });
    const r = check();
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('No problems found.');
  });

  it('AC7: no notes/ folder → no problem', async () => {
    await writeNotes(null);
    const r = check();
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('No problems found.');
  });
});
