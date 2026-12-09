// `/mk-learn-shallow` and `/mk-learn-deep` replace `/mk-learn` (BR5–BR8, AC6, AC8, AC9). Content checks by file + keywords.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { fileAt } from '../helpers/repo-root.js';
import { hasRepoFile } from '../helpers/temp.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');
const lines = (text: string): string[] => text.split('\n');
const lineWith = (text: string, ...res: RegExp[]): string | undefined => lines(text).find((l) => res.every((re) => re.test(l)));
const NEG = /\b(no|never|not|don't|do not|nor|without)\b/i;

/** Text of the `## <title…>` section up to the next `## ` heading ('' when missing). */
function section(text: string, title: string): string {
  const all = lines(text);
  const start = all.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) return '';
  const end = all.findIndex((l, i) => i > start && l.startsWith('## '));
  return all.slice(start, end === -1 ? undefined : end).join('\n');
}

interface StepRow {
  readonly step: string;
  readonly who: string;
  readonly writes: string;
  readonly line: string;
}
/** Rows of the `| # | Who | Does | Writes | … |` steps table. */
function stepRows(text: string): StepRow[] {
  const all = lines(text);
  const head = all.findIndex((l) => /^\|\s*#\s*\|\s*Who\s*\|/.test(l));
  if (head === -1) return [];
  const rows: StepRow[] = [];
  for (const l of all.slice(head + 2)) {
    if (!l.startsWith('|')) break;
    const cells = l.split('|').slice(1, -1).map((c) => c.trim());
    rows.push({ step: cells[0] ?? '', who: (cells[1] ?? '').replace(/\*\*/g, ''), writes: cells[3] ?? '', line: l });
  }
  return rows;
}

/** The status.md template block (fenced) of a flow command. */
function statusTemplate(text: string): string {
  const m = /## status\.md template\n```\n([\s\S]*?)\n```/.exec(text);
  return m?.[1] ?? '';
}

const SHALLOW = 'commands/mk-learn-shallow.md';
const DEEP = 'commands/mk-learn-deep.md';
const OLD = 'commands/mk-learn.md';
const PRIVATE = hasRepoFile('.claude/skills');
const COMMAND_KEYS = ['typecheck', 'lint', 'test', 'test_related', 'format', 'install'];

describe('the learn split (BR6, BR7, BR8, AC6)', () => {
  it('AC6: commands/mk-learn-shallow.md and mk-learn-deep.md exist; commands/mk-learn.md is gone', () => {
    expect(hasRepoFile(SHALLOW), SHALLOW).toBe(true);
    expect(hasRepoFile(DEEP), DEEP).toBe(true);
    expect(hasRepoFile(OLD), OLD).toBe(false);
  });

  it.skipIf(!PRIVATE)('AC6: internal twins learn-shallow.md and learn-deep.md exist, learn.md is gone, docs/dev/README lists both', async () => {
    expect(hasRepoFile('.claude/commands/learn-shallow.md')).toBe(true);
    expect(hasRepoFile('.claude/commands/learn-deep.md')).toBe(true);
    expect(hasRepoFile('.claude/commands/learn.md')).toBe(false);
    const readme = await read('docs/dev/README.md');
    expect(lineWith(readme, /^\|/, /`\/learn-shallow`/, /learn-shallow\.md/), 'no /learn-shallow row').toBeDefined();
    expect(lineWith(readme, /^\|/, /`\/learn-deep`/, /learn-deep\.md/), 'no /learn-deep row').toBeDefined();
    expect(readme).not.toMatch(/commands\/learn\.md|\blearn\.md\b/);
  });

  it('AC6 (BR6): shallow writes index.md (rows linking code-map/) and structure.md, and no module notes', async () => {
    const text = await read(SHALLOW);
    expect(text).toContain('index.md');
    expect(text).toContain('structure.md');
    expect(text).toContain('code-map/');
    expect(stepRows(text).filter((r) => /modules\//.test(r.writes)).map((r) => r.line)).toEqual([]);
    expect(lineWith(text, NEG, /module notes?|modules\//i), 'no "no module notes" line').toBeDefined();
  });

  it('AC6 (BR6): shallow proposes the project commands, the developer confirms at the gate before config.yml `commands:` is written (missing keys only)', async () => {
    const text = await read(SHALLOW);
    for (const key of COMMAND_KEYS) expect(text, key).toMatch(new RegExp(`\`${key}\``));
    const rows = stepRows(text);
    const gates = rows.filter((r) => r.step.startsWith('◆'));
    expect(gates).toHaveLength(1);
    const gate = gates[0];
    expect(gate?.who).toBe('developer');
    expect(gate?.line).toMatch(/command/i);
    const writesConfig = rows.findIndex((r) => /config\.yml/.test(r.writes));
    expect(writesConfig, 'no step writes config.yml').toBeGreaterThan(-1);
    expect(rows.indexOf(gate!)).toBeLessThan(writesConfig);
    expect(lineWith(text, /missing|not (?:already )?(?:set|there|present)|absent/i, /config\.yml|commands:|keys?/i), 'no "only missing keys" line').toBeDefined();
  });

  it('AC6 (BR7): deep reuses shallow (points to its file, skips what exists) then writes a note per picked module', async () => {
    const text = await read(DEEP);
    expect(text).toContain('.claude/commands/mk-learn-shallow.md');
    expect(lineWith(text, /skip/i, /exist/i), 'no skip-what-exists line').toBeDefined();
    expect(stepRows(text).some((r) => /modules\/<m>\.md/.test(r.writes)), 'no step writes modules/<m>.md').toBe(true);
    expect(lineWith(text, /module/i, /\bdone\b/), 'no per-module done line').toBeDefined();
  });

  it('AC6 (BR7): both are resumable from status.md — shallow\'s template names /mk-learn-shallow; deep reuses it as /mk-learn-deep and resumes', async () => {
    const shallow = await read(SHALLOW);
    const t = statusTemplate(shallow);
    expect(t, 'shallow: no status.md template').not.toBe('');
    expect(lines(t)[0]).toMatch(/· \/mk-learn-shallow$/);
    expect(t).toMatch(/^Next: /m);
    expect(lineWith(shallow, /continue|resume/i, /status\.md|unfinished|not `?done`?/i), 'shallow: no resume line').toBeDefined();
    const deep = await read(DEEP);
    const own = statusTemplate(deep);
    if (own === '') expect(lineWith(deep, /status/i, /\/mk-learn-deep/), 'deep: no own template and no /mk-learn-deep status title').toBeDefined();
    else expect(lines(own)[0]).toMatch(/· \/mk-learn-deep$/);
    expect(lineWith(deep, /continue|resume/i, /not `?done`?/i), 'deep: no resume line').toBeDefined();
    expect(deep).toMatch(/Next: /);
    for (const [rel, text] of [[SHALLOW, shallow], [DEEP, deep]] as const) expect(text, rel).toMatch(/\.maestrokit\/specs\/<[^>]+>-learn[\w-]*\//);
  });
});

describe('lookup reads the code map (BR5, AC8)', () => {
  /** Order of index → note → code-map/ → where → code on one line; problems listed. */
  function orderProblems(line: string | undefined): string[] {
    if (line === undefined) return ['no line naming code-map/'];
    const at = {
      index: line.search(/\bindex\b/),
      note: line.search(/\bnote\b/),
      codeMap: line.indexOf('code-map/'),
      where: line.search(/\bwhere\b/),
      code: Math.max(...[...line.matchAll(/\bcode\b(?!-map)/g)].map((m) => m.index)),
    };
    const order = ['index', 'note', 'codeMap', 'where', 'code'] as const;
    const problems: string[] = [];
    for (const k of order) if (at[k] < 0 || !Number.isFinite(at[k])) problems.push(`no ${k}`);
    for (let i = 1; i < order.length; i++) if (at[order[i - 1]!] >= at[order[i]!]) problems.push(`${order[i - 1]!} not before ${order[i]!}`);
    return problems;
  }

  it('AC8: mk-knowledge Lookup (R2) reads index → note → code-map/<folder>.md → where → code', async () => {
    const lookup = section(await read('shared/mk-knowledge/SKILL.md'), 'Lookup');
    expect(lookup).not.toBe('');
    expect(orderProblems(lineWith(lookup, /code-map\//))).toEqual([]);
  });

  it('AC8: mk-knowledge version is bumped to at least 1.8.0', async () => {
    const v = /^version:\s*(\S+)\s*$/m.exec(await read('shared/mk-knowledge/SKILL.md'))?.[1] ?? '';
    const [major, minor] = v.split('.').map(Number);
    expect((major ?? 0) > 1 || ((major ?? 0) === 1 && (minor ?? 0) >= 8), `mk-knowledge ${v}`).toBe(true);
  });

  it('AC8: rules/mk-rules.md R2 names code-map/ in the same order', async () => {
    expect(orderProblems(lineWith(await read('rules/mk-rules.md'), /\*\*R2\b/, /code-map\//))).toEqual([]);
  });

  it.skipIf(!PRIVATE)('AC8: internal knowledge Lookup and dev-rules R2 name code-map/ in the same order', async () => {
    const lookup = section(await read('docs/dev/steps/knowledge/SKILL.md'), 'Lookup');
    expect(orderProblems(lineWith(lookup, /code-map\//)), 'knowledge').toEqual([]);
    expect(orderProblems(lineWith(await read('.claude/rules/dev-rules.md'), /\*\*R2\b/, /code-map\//)), 'dev-rules').toEqual([]);
  });

  it('AC8: README lists /mk-learn-shallow and /mk-learn-deep (features and installed files), not mk-learn.md', async () => {
    const text = await read('README.md');
    const features = section(text, 'The flows'); // was "What it does", merged into the flows table
    expect(features).toMatch(/`\/mk-learn-shallow\b/);
    expect(features).toMatch(/`\/mk-learn-deep\b/);
    const installed = lineWith(text, /\.claude\/commands\//, /mk-feat\.md/);
    expect(installed).toMatch(/mk-learn-shallow\.md/);
    expect(installed).toMatch(/mk-learn-deep\.md/);
    expect(text).not.toMatch(/mk-learn\.md/);
  });

  it('AC8: README says "Supported languages: JavaScript / TypeScript, Dart"', async () => {
    expect(await read('README.md')).toContain('Supported languages: JavaScript / TypeScript, Dart');
  });

  it.skipIf(!hasRepoFile('.gitignore'))('AC8: .gitignore ignores the generated docs/dev/knowledge/code-map/', async () => {
    expect(lines(await read('.gitignore')).map((l) => l.trim())).toContain('docs/dev/knowledge/code-map/');
  });
});

describe('token measure (AC9)', () => {
  it('AC9: deep points to shallow instead of repeating its text (≤ 2 long lines shared)', async () => {
    const long = (t: string): Set<string> =>
      new Set(lines(t).map((l) => l.trim()).filter((l) => l.length >= 60 && !/^\|[-| ]+\|$/.test(l)));
    const shallow = long(await read(SHALLOW));
    const shared = [...long(await read(DEEP))].filter((l) => shallow.has(l));
    expect(shared.length, shared.join('\n')).toBeLessThanOrEqual(2);
  });
});
