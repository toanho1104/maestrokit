import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { readmePart } from '../helpers/readme.js';
import { fileAt, hasRootFile } from '../helpers/repo-root.js';
import { exists } from '../helpers/temp.js';

// UI design in the Architect step of /mk-feat (AC1–AC9): the plan designs the screens against a project design system.
// Content checks pin the meaning with short substrings, not whole sentences.

const UI_DESIGN = 'shared/mk-plan/references/ui-design.md';
const MK_PLAN = 'shared/mk-plan/SKILL.md';
const MK_KNOWLEDGE = 'shared/mk-knowledge/SKILL.md';
const MK_TEST = 'agents/tester/skills/mk-test/SKILL.md';
const MK_IMPLEMENT = 'shared/mk-implement/SKILL.md';
const MK_FEAT = 'commands/mk-feat.md';
const MK_FEAT_FAST = 'commands/mk-feat-fast.md';
const README = 'README.md';
const OVERVIEW = 'docs/overview.md';

/** Size of shared/mk-plan/SKILL.md on `dev` before this change (bytes); AC4 allows 600 more. */
const MK_PLAN_BYTES_BEFORE = 3312;

const abs = (rel: string): string => fileAt(rel);
const read = async (rel: string): Promise<string> => (await readFile(abs(rel), 'utf8')).replace(/\r\n/g, '\n');
/** The reference file; a clear failure while it does not exist yet. */
async function uiDesign(): Promise<string> {
  expect(await exists(abs(UI_DESIGN)), `${UI_DESIGN} is missing`).toBe(true);
  return read(UI_DESIGN);
}

/** Lines that match every pattern. */
const linesWith = (text: string, ...res: readonly (RegExp | string)[]): string[] =>
  text.split('\n').filter((l) => res.every((re) => (typeof re === 'string' ? l.includes(re) : re.test(l))));

/** Per line: true when it is inside a ``` fence (the fence lines included). */
function fenced(lines: readonly string[]): boolean[] {
  let open = false;
  return lines.map((l) => {
    const isFence = l.trimStart().startsWith('```');
    const inside = open || isFence;
    if (isFence) open = !open;
    return inside;
  });
}
/** Text of the `## <title…>` section up to the next `## ` heading; headings inside a code fence do not count. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  const inFence = fenced(lines);
  const isHeading = (i: number): boolean => !inFence[i] && lines[i]!.startsWith('## ');
  const start = lines.findIndex((l, i) => isHeading(i) && l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((_l, i) => i > start && isHeading(i));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}
/** Lines inside the code fences of a text (the fence lines left out). */
function fenceBody(text: string): string[] {
  const lines = text.split('\n');
  const inFence = fenced(lines);
  return lines.filter((l, i) => inFence[i] && !l.trimStart().startsWith('```'));
}

/** Framework, library and stack words a stack-neutral process file must not name. */
const STACK_WORDS: readonly RegExp[] = [
  /\breact\b/i, /react[ -]native/i, /\bRN\b/, /\bexpo\b/i, /flutter/i, /\bdart\b/i, /\bjest\b/i, /pubspec/i,
  /tailwind/i, /nativewind/i, /styled-components/i, /\bStyleSheet\b/, /\bThemeData\b/, /cupertino/i, /material (design|ui|3)/i,
  /\bswiftui\b/i, /jetpack/i, /\b(tsx|jsx)\b/i,
];

describe('references/ui-design.md: when and what to read (AC1)', () => {
  it('AC1: exists and holds at most 40 lines', async () => {
    const text = await uiDesign();
    expect(text.replace(/\n$/, '').split('\n').length).toBeLessThanOrEqual(40);
  });

  it('AC1: names no framework or library (stack-neutral)', async () => {
    const hits: string[] = [];
    (await uiDesign()).split('\n').forEach((line, i) => {
      const re = STACK_WORDS.find((r) => r.test(line));
      if (re) hits.push(`${String(i + 1)}: ${String(re)}`);
    });
    expect(hits).toEqual([]);
  });

  it('AC1: is read only when `requirements.md` has `## UI`', async () => {
    expect(linesWith(await uiDesign(), /only (when|if)/i, 'requirements.md', '## UI')).not.toEqual([]);
  });

  it('AC1: reads `.maestrokit/knowledge/design-system.md`', async () => {
    expect(await uiDesign()).toContain('.maestrokit/knowledge/design-system.md');
  });

  it('AC1: a design source in the requirements is followed exactly', async () => {
    expect(linesWith(await uiDesign(), /design source/i, /exact/i)).not.toEqual([]);
  });

  it('AC1: no design source → propose a design consistent with the design system', async () => {
    expect(linesWith(await uiDesign(), /propos/i, /consistent/i, /design[- ]system/i)).not.toEqual([]);
  });

  it('AC1: the result is a `## UI` section in `plan.md`', async () => {
    expect(linesWith(await uiDesign(), '## UI', 'plan.md')).not.toEqual([]);
  });
});

describe('references/ui-design.md: what `## UI` holds per screen (AC2)', () => {
  it.each<[string, readonly (RegExp | string)[]]>([
    ['per screen, the layout top to bottom', [/layout/i, /top to bottom/i]],
    ['components reused, with name and path, found with `npx maestrokit where`', [/reus/i, /\bname\b/i, /\bpath\b/i, 'npx maestrokit where']],
    ['new shared and screen-only components', [/new shared/i, /screen[- ]only/i]],
    ['tokens used, no raw values', [/\btokens?\b/i, /\braw\b/i]],
    ['what the user sees in each state: loading, empty, error, success', [/loading/i, /empty/i, /error/i, /success/i]],
    ['accessibility labels', [/accessib/i, /label/i]],
    ['dark mode when the app has it', [/dark mode/i, /\b(when|if)\b/i]],
  ])('AC2: %s', async (_label, needles) => {
    const text = await uiDesign();
    expect(text, 'no "per screen" wording').toMatch(/\b(per|each|every) screen\b/i);
    expect(linesWith(text, ...needles)).not.toEqual([]);
  });
});

describe('references/ui-design.md: the design-system item (AC3)', () => {
  it('AC3: it is a first-UI-feature item, raised when `design-system.md` is missing', async () => {
    const text = await uiDesign();
    expect(text).toMatch(/first UI (feature|flow)/i);
    expect(linesWith(text, 'design-system.md', /missing/i)).not.toEqual([]);
  });

  it('AC3: proposed from the existing code: token / theme files, shared components via the code map and `where`', async () => {
    const text = await uiDesign();
    expect(text).toMatch(/existing code/i);
    expect(text).toMatch(/\btoken\b[^\n]*\btheme\b|\btheme\b[^\n]*\btoken\b/i);
    expect(linesWith(text, /code[- ]map/i, /\bwhere\b/)).not.toEqual([]);
  });

  it('AC3: at most 40 lines with `Tokens:`, `Components:` and `Patterns:`', async () => {
    const text = await uiDesign();
    expect(linesWith(text, 'design-system.md', '≤ 40 lines').length + linesWith(text, /propos/i, '≤ 40 lines').length).toBeGreaterThan(0);
    for (const key of ['Tokens:', 'Components:', 'Patterns:']) expect(text, key).toContain(key);
  });

  it('AC3: `Components:` is name → path → use; `Patterns:` covers the screen skeleton, forms and feedback', async () => {
    const text = await uiDesign();
    expect(linesWith(text, 'Components:', /name\s*→\s*path\s*→\s*use/i)).not.toEqual([]);
    expect(linesWith(text, 'Patterns:', /skeleton/i, /forms?/i, /feedback/i)).not.toEqual([]);
  });

  it('AC3: an empty project → the item comes from the design source', async () => {
    expect(linesWith(await uiDesign(), /empty project/i, /design source/i)).not.toEqual([]);
  });

  it('AC3: approved at gate ②; `mk-knowledge` writes the file', async () => {
    const text = await uiDesign();
    expect(text).toMatch(/gate ②/i);
    expect(linesWith(text, 'mk-knowledge', /writes?/i)).not.toEqual([]);
  });
});

describe('mk-plan: `## UI` in the plan, pointer to the reference (AC4)', () => {
  // Retargeted by ui-trigger AC5: the trigger is `requirements.md` has `## UI`, no longer "the feature has screens".
  it('AC4: the plan.md template has a `## UI` entry marked "only when" `requirements.md` has `## UI`', async () => {
    const template = fenceBody(section(await read(MK_PLAN), 'plan.md'));
    const start = template.findIndex((l) => l.startsWith('## UI'));
    expect(start, 'no `## UI` line in the plan.md template').toBeGreaterThanOrEqual(0);
    const end = template.findIndex((l, i) => i > start && l.startsWith('## '));
    expect(template.slice(start, end === -1 ? undefined : end).join('\n')).toMatch(/only when[^\n]*requirements\.md[^\n]*## UI/i);
  });

  it('AC4: one short section points to `references/ui-design.md`, read only when `requirements.md` has `## UI`', async () => {
    const text = await read(MK_PLAN);
    expect(linesWith(text, 'references/ui-design.md', /only (when|if)/i, 'requirements.md', '## UI')).not.toEqual([]);
    const lines = text.split('\n');
    const inFence = fenced(lines);
    const at = lines.findIndex((l) => l.includes('references/ui-design.md'));
    let head = at;
    while (head > 0 && !(lines[head]!.startsWith('## ') && !inFence[head])) head -= 1;
    const body = section(text, lines[head]!.slice(3)).split('\n').slice(1).filter((l) => l.trim() !== '');
    expect(body.length, `section "${lines[head]!}" is not short`).toBeLessThanOrEqual(3);
  });

  it('AC4: the Gate ② line lists the UI section and the design-system item', async () => {
    const gate = (await read(MK_PLAN)).split('\n').find((l) => l.startsWith('Gate ②'));
    expect(gate, 'no Gate ② line').toBeDefined();
    expect(gate).toMatch(/\bUI\b/);
    expect(gate).toMatch(/design[- ]system/i);
  });

  it(`AC4: the file grows by at most 600 bytes (≤ ${String(MK_PLAN_BYTES_BEFORE + 600)})`, async () => {
    expect((await readFile(abs(MK_PLAN))).length).toBeLessThanOrEqual(MK_PLAN_BYTES_BEFORE + 600);
  });
});

describe('mk-knowledge: design-system.md in the tree (AC5)', () => {
  it('AC5: `## Files` lists `design-system.md` (≤ 40 lines) and what it holds', async () => {
    const row = linesWith(section(await read(MK_KNOWLEDGE), 'Files'), /^- `design-system\.md`/);
    expect(row, 'no `design-system.md` row under ## Files').toHaveLength(1);
    expect(row[0]).toContain('≤ 40 lines');
    expect(row[0]).toMatch(/token/i);
    expect(row[0]).toMatch(/component/i);
  });

  it('AC5: Lookup says UI work reads it', async () => {
    expect(linesWith(section(await read(MK_KNOWLEDGE), 'Lookup'), 'design-system.md', /\bUI\b/)).not.toEqual([]);
  });

  it('AC5: Update writes the approved file on the first UI flow', async () => {
    const update = section(await read(MK_KNOWLEDGE), 'Update');
    expect(linesWith(update, 'design-system.md', /first UI (flow|feature)/i, /approved|gate ②/i)).not.toEqual([]);
  });

  it('AC5: Update adds new shared components or tokens on later flows', async () => {
    const update = section(await read(MK_KNOWLEDGE), 'Update');
    expect(update).toContain('design-system.md');
    expect(linesWith(update, /\bnew\b/i, /components?/i, /tokens?/i)).not.toEqual([]);
  });
});

describe('mk-test: UI states and raw values (AC6)', () => {
  it('AC6: step 3 — a `## UI` in `plan.md` → at least one case per state it names', async () => {
    const step3 = section(await read(MK_TEST), 'Step 3');
    expect(linesWith(step3, '## UI', /states?/i, /at least (one|1)|≥ ?1/i)).not.toEqual([]);
  });

  it('AC6: step 3 — the state cases stay inside the 7-per-AC cap', async () => {
    const step3 = section(await read(MK_TEST), 'Step 3');
    expect(linesWith(step3, '## UI', /states?/i, /\b7\b|\bcap\b|\blimit\b/i)).not.toEqual([]);
    expect(step3).toMatch(/at most 7 test cases per AC/i);
  });

  it('AC6: step 5 — every named state has a passing test or a manual-check line', async () => {
    const step5 = section(await read(MK_TEST), 'Step 5');
    expect(linesWith(step5, /states?/i, /\btest\b/i, /manual/i)).not.toEqual([]);
  });

  it('AC6: step 5 — a raw colour / size / spacing value outside the tokens in changed UI files is a COST finding', async () => {
    const step5 = section(await read(MK_TEST), 'Step 5');
    expect(linesWith(step5, /\braw\b/i, /colou?r/i, /size/i, /spacing/i, /tokens?/i, 'COST')).not.toEqual([]);
  });

  it('AC6: the UI wording names no framework or library', async () => {
    const text = await read(MK_TEST);
    const ui = linesWith(text, '## UI').concat(linesWith(text, /\braw\b/i));
    expect(ui, 'no UI wording yet').not.toEqual([]);
    expect(ui.filter((l) => STACK_WORDS.some((re) => re.test(l)))).toEqual([]);
  });
});

describe('mk-implement: code against `## UI` (AC7)', () => {
  const steps = async (): Promise<string[]> => section(await read(MK_IMPLEMENT), 'Per task').split('\n');

  it('AC7: a task step reads `plan.md` `## UI` when present', async () => {
    const hits = (await steps()).filter((l) => /^\d+\./.test(l) && !/self-review/i.test(l) && l.includes('## UI'));
    expect(hits, 'no task step names `## UI`').not.toEqual([]);
    expect(hits.some((l) => /\b(when|if)\b/i.test(l))).toBe(true);
  });

  it('AC7: the self-review line asks whether the code matches `## UI` (layout, reused components, tokens)', async () => {
    const review = (await steps()).filter((l) => /self-review/i.test(l));
    expect(review).toHaveLength(1);
    expect(review[0]).toContain('## UI');
    for (const re of [/match/i, /layout/i, /reus/i, /tokens?/i]) expect(review[0], String(re)).toMatch(re);
  });
});

describe('mk-feat.md: the Architect step names the UI part (AC8)', () => {
  const rows = async (): Promise<string[]> => section(await read(MK_FEAT), 'Steps').split('\n').filter((l) => l.startsWith('|'));
  const cells = (row: string): string[] => row.split('|').slice(1, -1).map((c) => c.trim());

  // Retargeted by ui-trigger AC4: step 2 runs the UI part "when the requirements have `## UI`".
  it('AC8: the step-2 row names the UI part "when the requirements have `## UI`"; the role stays Architect', async () => {
    const step2 = (await rows()).filter((r) => cells(r)[0] === '2');
    expect(step2).toHaveLength(1);
    expect(cells(step2[0]!)[1]).toBe('main · Architect');
    expect(step2[0]).toMatch(/\bUI\b/);
    expect(step2[0]).toMatch(/when the requirements have `## UI`/i);
  });

  it('AC8: the gate ② text shows the UI part', async () => {
    expect(linesWith(await read(MK_FEAT), /◆②|gate ②/i, /\bUI\b/)).not.toEqual([]);
  });

  it('AC8: no new row, role or gate in the steps table', async () => {
    const body = (await rows()).slice(2).map(cells);
    expect(body.map((c) => c[0])).toEqual(['1', '◆①', '2', '◆②', '3', '4', '5', '—', '6', '7']);
    expect(body.map((c) => (c[1] ?? '').replace(/\*/g, ''))).toEqual([
      'main · Analyst', 'developer', 'main · Architect', 'developer', 'mk-tester · Tester', 'main · Developer',
      'mk-tester · Tester', 'main · Developer', 'main · Knowledge keeper', 'main · Lead',
    ]);
  });

  it('AC8: mk-feat-fast.md still follows mk-feat.md and adds no UI step of its own', async () => {
    const fast = await read(MK_FEAT_FAST);
    expect(fast).toMatch(/Run `\.claude\/commands\/mk-feat\.md` exactly/);
    expect(linesWith(fast, 'Architect', /as in `mk-feat\.md`/)).not.toEqual([]);
    expect(fast).not.toMatch(/ui-design\.md|design-system\.md/);
  });
});

describe('README and overview mention the UI design and design-system.md (AC9)', () => {
  it('AC9: the README flow description says the plan includes the UI design', async () => {
    const flow = readmePart(await read(README), 'How a `/mk-feat` flow runs');
    expect(flow, 'no flow part in the README').not.toBe('');
    expect(linesWith(flow, /\bplan\b/i, /\bUI\b/)).not.toEqual([]);
  });

  it('AC9: the README flow description says `design-system.md` lives in the knowledge tree', async () => {
    const flow = readmePart(await read(README), 'How a `/mk-feat` flow runs');
    expect(linesWith(flow, 'design-system.md', /knowledge/i)).not.toEqual([]);
  });

  // docs/ is not in the public copy
  it.skipIf(!hasRootFile(OVERVIEW))('AC9: docs/overview.md says the plan includes the UI design', async () => {
    expect(linesWith(await read(OVERVIEW), /\bplan\b/i, /\bUI design\b|\bUI\b[^\n]*\bdesign/i)).not.toEqual([]);
  });

  it.skipIf(!hasRootFile(OVERVIEW))('AC9: docs/overview.md says `design-system.md` lives in the knowledge tree', async () => {
    const text = await read(OVERVIEW);
    const inTree = linesWith(section(text, '5. The knowledge tree'), 'design-system.md');
    expect(inTree.length + linesWith(text, 'design-system.md', /knowledge/i).length).toBeGreaterThan(0);
  });
});
