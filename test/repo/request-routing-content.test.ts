// Request routing and question rounds: step 1 of `/mk-feat` and `/mk-fix` checks the request fits the command,
// keeps a backlog for extra features, and asks questions in short rounds (BR1–BR7).
// Content checks by file + keywords, never whole sentences.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bodyOf } from '../helpers/codex.js';
import { hasRepoFile, REPO_ROOT } from '../helpers/temp.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');
const size = async (rel: string): Promise<number> => (await stat(path.join(REPO_ROOT, ...rel.split('/')))).size;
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
const version = (text: string): string | undefined => /^version:\s*(\S+)\s*$/m.exec(text)?.[1];
const atLeast = (v: string | undefined, min: string): boolean => {
  const a = (v ?? '').split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? NaN) !== (b[i] ?? 0)) return (a[i] ?? -1) > (b[i] ?? 0);
  }
  return true;
};

// Product files
const MK_FEAT = 'commands/mk-feat.md';
const MK_FIX = 'commands/mk-fix.md';
const MK_CLARIFY = 'shared/mk-clarify/SKILL.md';
const MK_DEBUG = 'shared/mk-debug/SKILL.md';
const README = 'README.md';
const BACKLOG = '.maestrokit/backlog.md';

// Internal copies (private repo only)
const FEAT = '.claude/commands/feat.md';
const FIX = '.claude/commands/fix.md';
const CLARIFY = 'docs/dev/steps/clarify/SKILL.md';
const DEBUG = 'docs/dev/steps/debug/SKILL.md';
const PRIVATE = hasRepoFile('.claude/skills');

const NEW_BEHAVIOR = /new behavio(u)?r|does(n't| not) exist|new feature/i;
const BUG = /\bbug\b/i;
const SWITCH = /\bswitch\b/i;
const KEEP = /\bkeep\b/i;
const RECOMMEND = /recommend/i;
const SEVERAL = /several|multiple|more than one|N features/i;

describe('/mk-fix step 1 routes new behavior to /mk-feat (BR1)', () => {
  it('AC1: mk-debug step 1 names new behavior → recommend /mk-feat', async () => {
    const step1 = section(await read(MK_DEBUG), 'Step 1');
    expect(lineWith(step1, /\/mk-feat\b/, NEW_BEHAVIOR, RECOMMEND), 'no step-1 line routes new behavior to /mk-feat').toBeDefined();
  });

  it('AC1: mk-debug step 1 offers switch or keep fixing', async () => {
    const step1 = section(await read(MK_DEBUG), 'Step 1');
    expect(lineWith(step1, SWITCH)).toBeDefined();
    expect(lineWith(step1, KEEP)).toBeDefined();
  });

  it('AC1: mk-debug step 1 stops before bug.md', async () => {
    const step1 = section(await read(MK_DEBUG), 'Step 1');
    expect(lineWith(step1, /\/mk-feat\b/, /before[^\n]*`?bug\.md|no `?bug\.md|not write[^\n]*bug\.md/i)).toBeDefined();
  });

  it('AC1: a switch continues at /mk-feat step 1 with the description in requirements.md and deletes the fix spec folder', async () => {
    const text = [section(await read(MK_DEBUG), 'Step 1'), await read(MK_FIX)].join('\n');
    expect(lineWith(text, SWITCH, /step 1/i, /requirements\.md/), 'switch → step 1 with requirements.md').toBeDefined();
    expect(lineWith(text, SWITCH, /delete/i), 'switch deletes the old spec folder').toBeDefined();
  });

  it('AC1: mk-fix.md step 1 names the route to /mk-feat (switch / keep)', async () => {
    expect(lineWith(await read(MK_FIX), /\/mk-feat\b/, SWITCH)).toBeDefined();
  });

  it('AC1: from /mk-fix-notest a switch goes to /mk-feat-notest', async () => {
    const text = [await read(MK_DEBUG), await read(MK_FIX)].join('\n');
    expect(lineWith(text, SWITCH, /-notest/)).toBeDefined();
  });
});

describe('/mk-feat step 1 routes a bug to /mk-fix (BR2)', () => {
  it('AC2: mk-clarify names a bug in existing behavior → recommend /mk-fix', async () => {
    expect(lineWith(bodyOf(await read(MK_CLARIFY)), /\/mk-fix\b/, BUG, RECOMMEND)).toBeDefined();
  });

  it('AC2: mk-clarify offers switch or keep building', async () => {
    const body = bodyOf(await read(MK_CLARIFY));
    expect(lineWith(body, SWITCH)).toBeDefined();
    expect(lineWith(body, KEEP)).toBeDefined();
  });

  it('AC2: a switch continues at /mk-fix step 1 with the description in bug.md and deletes the feature spec folder', async () => {
    const text = [bodyOf(await read(MK_CLARIFY)), await read(MK_FEAT)].join('\n');
    expect(lineWith(text, SWITCH, /step 1/i, /bug\.md/), 'switch → step 1 with bug.md').toBeDefined();
    expect(lineWith(text, SWITCH, /delete/i), 'switch deletes the old spec folder').toBeDefined();
  });

  it('AC2: mk-feat.md step 1 names the route to /mk-fix (switch / keep)', async () => {
    expect(lineWith(await read(MK_FEAT), /\/mk-fix\b/, SWITCH)).toBeDefined();
  });

  it('AC2: from /mk-feat-notest a switch goes to /mk-fix-notest', async () => {
    const text = [bodyOf(await read(MK_CLARIFY)), await read(MK_FEAT)].join('\n');
    expect(lineWith(text, SWITCH, /-notest/)).toBeDefined();
  });
});

describe('/mk-feat step 1 puts extra features in the backlog (BR3, BR4)', () => {
  it('AC3: mk-clarify: several features → .maestrokit/backlog.md', async () => {
    expect(lineWith(bodyOf(await read(MK_CLARIFY)), SEVERAL, /\.maestrokit\/backlog\.md/)).toBeDefined();
  });

  it('AC3: mk-clarify lists them in dependency order, one line each', async () => {
    expect(bodyOf(await read(MK_CLARIFY))).toMatch(/dependency order|order of dependenc|dependenc[^\n]*order|order[^\n]*dependenc/i);
  });

  it('AC3: mk-clarify: gate ① approves the list with the requirements', async () => {
    expect(lineWith(bodyOf(await read(MK_CLARIFY)), /gate ①/i, /list|backlog/i)).toBeDefined();
  });

  it('AC3: mk-clarify: this flow builds the first one only', async () => {
    expect(bodyOf(await read(MK_CLARIFY))).toMatch(/first (one|feature) only|only the first|builds? the first/i);
  });

  it('AC3: mk-clarify gives the backlog line format: `- [ ]` open, `- [x]` built, `(after: <feature> | none)`', async () => {
    const body = bodyOf(await read(MK_CLARIFY));
    expect(body).toContain('- [ ] <feature> — <one line> (after: <feature> | none)');
    expect(body).toContain('- [x]');
  });

  it('AC3: mk-feat.md step 7 ticks the built line and names the next open one ("type `/mk-feat` to start it")', async () => {
    const report = section(await read(MK_FEAT), 'Report');
    expect(report).toContain(BACKLOG);
    expect(report).toMatch(/tick|- \[x\]|`\[x\]`/i);
    expect(lineWith(report, /next/i, /\/mk-feat\b/)).toBeDefined();
  });
});

describe('/mk-feat with no description (BR5)', () => {
  it('AC4: mk-feat.md: no description → the first open backlog line', async () => {
    expect(lineWith(await read(MK_FEAT), /no description|without a description|empty/i, /backlog\.md/, /first/i)).toBeDefined();
  });

  it('AC4: mk-feat.md: only a line whose `after:` is built', async () => {
    expect(lineWith(await read(MK_FEAT), /backlog\.md/, /after/i, /built|\[x\]|done/i)).toBeDefined();
  });

  it('AC4: mk-feat.md: no backlog or none open → ask what to build', async () => {
    expect(lineWith(await read(MK_FEAT), /no backlog|none open|nothing open|no open/i, /\bask/i)).toBeDefined();
  });

  it('AC4: README names .maestrokit/backlog.md', async () => {
    expect(await read(README)).toContain(BACKLOG);
  });

  it('AC4: README says `/mk-feat` with no description starts the next backlog feature', async () => {
    expect(lineWith(await read(README), /\/mk-feat\b/, /no description|without a description|alone|on its own/i)).toBeDefined();
  });
});

describe('questions in rounds (BR6)', () => {
  it.each([MK_CLARIFY, MK_DEBUG])('AC5: %s asks ≤ 5 per round, ≤ 17 in total, each with a recommendation and a default', async (rel) => {
    const body = bodyOf(await read(rel));
    expect(lineWith(body, /≤ ?5/, /round/i), '≤ 5 per round').toBeDefined();
    expect(lineWith(body, /≤ ?17/, /total/i), '≤ 17 in total').toBeDefined();
    expect(lineWith(body, /round/i, /recommend/i, /default/i), 'recommendation and default').toBeDefined();
  });

  it.each([MK_CLARIFY, MK_DEBUG])('AC5: %s: a later round only asks what the answers raised', async (rel) => {
    expect(lineWith(bodyOf(await read(rel)), /later round/i, /only/i, /answer/i)).toBeDefined();
  });

  it.each([MK_CLARIFY, MK_DEBUG])('AC5: %s: anything still unclear → `## Open` with the assumption taken', async (rel) => {
    expect(lineWith(bodyOf(await read(rel)), /\bOpen\b/, /assum/i)).toBeDefined();
  });

  it('AC5: no "one batch" left in mk-clarify, mk-debug, mk-feat.md, mk-fix.md', async () => {
    for (const rel of [MK_CLARIFY, MK_DEBUG, MK_FEAT, MK_FIX]) expect(await read(rel), rel).not.toMatch(/one batch/i);
  });
});

describe.skipIf(!PRIVATE)('internal mirror (BR7)', () => {
  it('AC6: debug step 1: new behavior → recommend /feat, switch / keep', async () => {
    const step1 = section(await read(DEBUG), 'Step 1');
    expect(lineWith(step1, /\/feat\b/, NEW_BEHAVIOR, RECOMMEND)).toBeDefined();
    expect(lineWith(step1, SWITCH)).toBeDefined();
    expect(lineWith(step1, KEEP)).toBeDefined();
  });

  it('AC6: clarify: a bug → recommend /fix, switch / keep', async () => {
    const body = bodyOf(await read(CLARIFY));
    expect(lineWith(body, /\/fix\b/, BUG, RECOMMEND)).toBeDefined();
    expect(lineWith(body, SWITCH)).toBeDefined();
    expect(lineWith(body, KEEP)).toBeDefined();
  });

  it('AC6: clarify: several features → rows for docs/dev/plan.md after gate ①, first one only', async () => {
    const body = bodyOf(await read(CLARIFY));
    expect(lineWith(body, SEVERAL, /docs\/dev\/plan\.md/)).toBeDefined();
    expect(body).toMatch(/gate ①|approv/i);
    expect(body).toMatch(/first (one|feature) only|only the first|builds? the first/i);
    expect(body).not.toContain(BACKLOG);
  });

  it('AC6: feat.md: no description → the top `todo` row of docs/dev/plan.md', async () => {
    expect(lineWith(await read(FEAT), /no description|without a description|empty/i, /plan\.md/, /todo/)).toBeDefined();
  });

  it.each([CLARIFY, DEBUG])('AC6: %s asks in rounds (≤ 5, ≤ 17 in total, later rounds from the answers), no "one batch"', async (rel) => {
    const body = bodyOf(await read(rel));
    expect(lineWith(body, /≤ ?5/, /round/i)).toBeDefined();
    expect(lineWith(body, /≤ ?17/, /total/i)).toBeDefined();
    expect(lineWith(body, /later round/i, /answer/i)).toBeDefined();
    expect(body).not.toMatch(/one batch/i);
  });

  it('AC6: fix.md and feat.md step 1 name the switch to the other flow', async () => {
    expect(lineWith(await read(FIX), /\/feat\b/, SWITCH), 'fix.md → /feat').toBeDefined();
    expect(lineWith(await read(FEAT), /\/fix\b/, SWITCH), 'feat.md → /fix').toBeDefined();
  });
});

describe('Codex: step skills are copied as is, so they name the Codex form too (BR1, BR2)', () => {
  it.each([
    [MK_DEBUG, 'mk-feat'],
    [MK_CLARIFY, 'mk-fix'],
  ])('AC7: %s names `$%s` next to the route', async (rel, flow) => {
    const body = bodyOf(await read(rel));
    expect(body).toContain(`/${flow}`);
    expect(body).toContain(`$${flow}`);
    if (body.includes('.claude/commands/')) expect(body, 'Codex path of the other flow').toContain('.agents/skills/');
  });

  it.each([MK_CLARIFY, MK_DEBUG])('AC7: %s version ≥ 1.3.0', async (rel) => {
    expect(atLeast(version(await read(rel)), '1.3.0'), `${rel}: ${version(await read(rel))}`).toBe(true);
  });
});

// Sizes at base 891bf3a (bytes), before this feature.
const BEFORE: Readonly<Record<string, number>> = { [MK_FEAT]: 6838, [MK_FIX]: 6331, [MK_CLARIFY]: 2409, [MK_DEBUG]: 2458 };

describe('token measure (AC8)', () => {
  it('AC8: mk-feat.md + mk-fix.md + mk-clarify + mk-debug grow ≤ 15 % in bytes', async () => {
    const before = Object.values(BEFORE).reduce((a, b) => a + b, 0);
    let after = 0;
    for (const rel of Object.keys(BEFORE)) after += await size(rel);
    expect(after, `${before} → ${after}`).toBeLessThanOrEqual(Math.floor(before * 1.15));
  });
});
