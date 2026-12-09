import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { changesetPath, fileAt, hasRootFile } from '../helpers/repo-root.js';
import { exists } from '../helpers/temp.js';

// UI design only for UI requests (AC1–AC8): the `## UI` part of /mk-feat runs when the request changes what the user
// sees or comes with a UI, not whenever the app has screens. Content checks pin meaning with short phrases.

const MK_CLARIFY = 'shared/mk-clarify/SKILL.md';
const MK_PLAN = 'shared/mk-plan/SKILL.md';
const UI_DESIGN = 'shared/mk-plan/references/ui-design.md';
const MK_FEAT = 'commands/mk-feat.md';
const README = 'README.md';
const MK_TEST = 'agents/tester/skills/mk-test/SKILL.md';
const MK_IMPLEMENT = 'shared/mk-implement/SKILL.md';
const CHANGESET = 'ui-only-when-asked.md';

/** Versions on `dev` before this change; AC8 needs a minor bump over each. */
const CLARIFY_BEFORE = { major: 1, minor: 3 };
const PLAN_BEFORE = { major: 1, minor: 8 };

/** The old trigger wording: the UI part keyed on the feature having screens. */
const OLD_TRIGGER = /features? (has|have|with) screens|has screens/i;

const read = async (rel: string): Promise<string> => (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');

/** Lines that match every pattern (a string = substring). */
function linesWith(text: string, ...needles: (string | RegExp)[]): string[] {
  return text.split('\n').filter((l) => needles.every((n) => (typeof n === 'string' ? l.includes(n) : n.test(l))));
}

/** The body of a `## <title…>` section, up to the next heading outside a code fence. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  let open = false;
  const inFence = lines.map((l) => {
    const isFence = l.trimStart().startsWith('```');
    const inside = open || isFence;
    if (isFence) open = !open;
    return inside;
  });
  const isHeading = (i: number): boolean => !inFence[i] && lines[i]!.startsWith('## ');
  const start = lines.findIndex((l, i) => isHeading(i) && l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((_l, i) => i > start && isHeading(i));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

/** The first fenced block of a section (the template). */
function fenceBody(text: string): string[] {
  const out: string[] = [];
  let open = false;
  for (const l of text.split('\n')) {
    if (l.trimStart().startsWith('```')) {
      open = !open;
      continue;
    }
    if (open) out.push(l);
  }
  return out;
}

/** The `version:` of a skill file as numbers. */
async function version(rel: string): Promise<{ major: number; minor: number; patch: number }> {
  const m = /^version:\s*(\d+)\.(\d+)\.(\d+)\s*$/m.exec(await read(rel));
  expect(m, `${rel} has no version:`).not.toBeNull();
  return { major: Number(m![1]), minor: Number(m![2]), patch: Number(m![3]) };
}

describe('mk-clarify: `## UI` only for a UI request or a sent UI (AC1–AC3)', () => {
  const uiSection = async (): Promise<string> => section(await read(MK_CLARIFY), 'UI');

  it('AC1: the §UI heading no longer says "when the feature has screens"', async () => {
    const heading = (await read(MK_CLARIFY)).split('\n').find((l) => /^## UI\b/.test(l) && !l.includes('requirements'));
    expect(heading).toBeDefined();
    expect(heading).not.toMatch(/screens/i);
    expect(heading).toMatch(/request|asked|only/i);
  });

  it('AC1: `## UI` is written when the request adds or changes what the user sees', async () => {
    const text = await uiSection();
    expect(text).toMatch(/only when/i);
    expect(text).toMatch(/new screen/i);
    expect(text).toMatch(/layout/i);
    expect(text).toMatch(/component/i);
    expect(text).toMatch(/UI states?|states/i);
  });

  it('AC1: or when the developer sent a UI (screenshot, design file, link, "like screen X")', async () => {
    const text = await uiSection();
    expect(text).toMatch(/screenshot/i);
    expect(text).toMatch(/design file/i);
    expect(text).toMatch(/link to a design|design link/i);
    expect(text).toMatch(/like screen/i);
  });

  it('AC1: logic, data, API, calculation, refactor → no `## UI`, even in an app with screens', async () => {
    const text = await uiSection();
    expect(text).toMatch(/otherwise/i);
    for (const re of [/logic/i, /data/i, /\bAPI\b/, /calculation/i, /refactor/i]) expect(text, String(re)).toMatch(re);
    expect(text).toMatch(/no `## UI`/);
    expect(text).toMatch(/even in an app with screens/i);
  });

  it('AC2: the requirements.md template marks `## UI` as conditional', async () => {
    const template = fenceBody(section(await read(MK_CLARIFY), 'requirements.md'));
    const ui = template.find((l) => l.startsWith('## UI'));
    expect(ui, 'no `## UI` line in the requirements.md template').toBeDefined();
    expect(ui).toMatch(/only/i);
    expect(ui).toMatch(/UI request|sent UI/i);
  });

  it('AC3: a sent UI is the design source, listed under `## UI` and followed exactly', async () => {
    expect(await uiSection()).toMatch(/design source/i);
    expect(linesWith(await read(UI_DESIGN), /design source/i, /followed exactly/i)).not.toEqual([]);
  });
});

describe('mk-feat.md: step 2 and gate ② (AC4)', () => {
  const rows = async (): Promise<string[]> => section(await read(MK_FEAT), 'Steps').split('\n').filter((l) => l.startsWith('|'));
  const cells = (row: string): string[] => row.split('|').slice(1, -1).map((c) => c.trim());

  it('AC4: step 2 runs the UI design "when the requirements have `## UI`"', async () => {
    const step2 = (await rows()).filter((r) => cells(r)[0] === '2');
    expect(step2).toHaveLength(1);
    expect(step2[0]).toMatch(/when the requirements have `## UI`/i);
    expect(step2[0]).not.toMatch(/screens/i);
  });

  it('AC4: the gate ② row names the design system, in the order plan, UI design, design system, dependencies, structure', async () => {
    const gate = (await rows()).filter((r) => cells(r)[0] === '◆②');
    expect(gate).toHaveLength(1);
    expect(cells(gate[0]!)[2]).toMatch(/approve plan, UI design, design system, new dependencies, structure/i);
  });

  it('AC4: the gates paragraph shows the UI design "when the requirements have `## UI`", not "when the feature has screens"', async () => {
    const text = await read(MK_FEAT);
    const l = linesWith(text, /gate ②/i, /UI design/i);
    expect(l).not.toEqual([]);
    expect(l.join('\n')).toMatch(/`## UI`/);
  });
});

describe('mk-plan and ui-design: the same trigger (AC5)', () => {
  it('AC5: the plan.md template `## UI` line says it is only when `requirements.md` has `## UI`', async () => {
    const template = fenceBody(section(await read(MK_PLAN), 'plan.md'));
    const start = template.findIndex((l) => l.startsWith('## UI'));
    expect(start, 'no `## UI` line in the plan.md template').toBeGreaterThanOrEqual(0);
    const next = template[start + 1] ?? '';
    expect(next).toMatch(/only when/i);
    expect(next).toMatch(/requirements\.md/);
    expect(next).toContain('## UI');
    expect(next).not.toMatch(/screens/i);
  });

  it('AC5: ui-design.md title and first line use the trigger `requirements.md` has `## UI`', async () => {
    const lines = (await read(UI_DESIGN)).split('\n');
    expect(lines[0]).toMatch(/^# UI design/);
    expect(lines[0]).not.toMatch(/screens/i);
    expect(lines.slice(0, 3).join('\n')).toMatch(/requirements\.md[^\n]*## UI/);
  });

  it.each([MK_CLARIFY, MK_PLAN, UI_DESIGN, MK_FEAT])('AC5: %s has no "has screens" wording left as the trigger', async (rel) => {
    expect(await read(rel)).not.toMatch(OLD_TRIGGER);
  });

  it('AC5: the mk-plan description no longer says "for features with screens"', async () => {
    const description = (await read(MK_PLAN)).split('\n').find((l) => l.startsWith('description:'));
    expect(description).toBeDefined();
    expect(description).not.toMatch(/screens/i);
    expect(description).toMatch(/UI design/);
  });
});

describe('README (AC6)', () => {
  const rows = async (): Promise<string[]> => (await read(README)).split('\n').filter((l) => l.startsWith('|'));

  it('AC6: the Architect row says "a feature that changes the UI or comes with a design"', async () => {
    const row = (await rows()).filter((r) => /\*\*Architect\*\*/.test(r) || /as \*\*Architect/.test(r));
    expect(row).toHaveLength(1);
    expect(row[0]).toMatch(/a feature that changes the UI or comes with a design/i);
    expect(row[0]).not.toMatch(/with screens/i);
  });

  it('AC6: the gate ② row says the same and names the design system', async () => {
    const row = (await rows()).filter((r) => /^\|\s*②/.test(r));
    expect(row).toHaveLength(1);
    expect(row[0]).toMatch(/a feature that changes the UI or comes with a design/i);
    expect(row[0]).toMatch(/design system/i);
    expect(row[0]).not.toMatch(/with screens/i);
  });

  it('AC6: the UI sentence says "a feature that changes the UI or comes with a design"', async () => {
    const l = linesWith(await read(README), /plan includes the UI design/i);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatch(/feature that changes the UI or comes with a design/i);
    expect(l[0]).not.toMatch(/has screens/i);
  });
});

describe('unchanged parts (AC7)', () => {
  it('AC7: /mk-learn-shallow still writes a design system for a project with screens', async () => {
    const text = await read('commands/mk-learn-shallow.md');
    expect(linesWith(text, /design[- ]system/i, /screens/i)).not.toEqual([]);
  });

  it('AC7: the tester\'s UI checks stay keyed on `## UI` in `plan.md`', async () => {
    expect(linesWith(await read(MK_TEST), '## UI', 'plan.md')).not.toEqual([]);
  });

  it('AC7: mk-implement still checks the code against `## UI`', async () => {
    expect(await read(MK_IMPLEMENT)).toContain('## UI');
  });
});

describe('versions and changeset (AC8)', () => {
  it('AC8: mk-clarify has a minor bump', async () => {
    const v = await version(MK_CLARIFY);
    expect(v.major).toBe(CLARIFY_BEFORE.major);
    expect(v.minor).toBeGreaterThan(CLARIFY_BEFORE.minor);
  });

  it('AC8: mk-plan has a minor bump', async () => {
    const v = await version(MK_PLAN);
    expect(v.major).toBe(PLAN_BEFORE.major);
    expect(v.minor).toBeGreaterThan(PLAN_BEFORE.minor);
  });

  // .changeset/ is at the repo root; the public copy may not carry it
  it.skipIf(!hasRootFile('.changeset/config.json'))('AC8: a changeset for `maestrokit` (patch or minor) exists', async () => {
    expect(await exists(changesetPath(CHANGESET)), `${CHANGESET} is missing`).toBe(true);
    const text = await readFile(changesetPath(CHANGESET), 'utf8');
    expect(text).toMatch(/^---\n"maestrokit": (patch|minor)\n---\n/);
  });

  it.skipIf(!hasRootFile('.changeset/config.json'))('AC8: the changeset wording is public-safe (no internal ids, no spec names)', async () => {
    expect(await exists(changesetPath(CHANGESET)), `${CHANGESET} is missing`).toBe(true);
    const body = (await readFile(changesetPath(CHANGESET), 'utf8')).replace(/^---\n[\s\S]*?\n---\n/, '');
    expect(body.trim().length).toBeGreaterThan(0);
    expect(body).not.toMatch(/\b[DPQ]\d{2,3}\b/);
    expect(body).not.toMatch(/docs\/dev|ui-trigger|\bspec\b/i);
    expect(body).toMatch(/UI/);
  });
});
