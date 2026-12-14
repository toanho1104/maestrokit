import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { repoPath } from './helpers/repo-root.js';
import { HAS_VIBE } from './vibe/helpers.js';
import { assistAll } from './vibe/assist-text.js';

// Clarifying questions: ask until clear, with a cap (AC1–AC4). Key-word checks, so the wording can change.
const read = async (p: string): Promise<string> => (await readFile(p, 'utf8')).replace(/\r\n/g, '\n');
const ASSIST = repoPath('packages/vibe/shared/mk-assist/SKILL.md');
const ASKING = repoPath('packages/vibe/shared/mk-assist/references/asking.md');
const CLARIFY = repoPath('packages/dev/shared/mk-clarify/SKILL.md');
const DEBUG = repoPath('packages/dev/shared/mk-debug/SKILL.md');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const version = (t: string): string => /^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '0.0.0';
const atLeast = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};
// The round rules live in mk-assist and its references/asking.md (read when the ready test fails); a missing file reads as ''.
// The skill and every file of its references/ (the run, the spec template and the fast path moved there too).
const askText = (): Promise<string> => Promise.resolve(assistAll());

describe.skipIf(!HAS_VIBE)('AC1: mk-assist asks in rounds until the ready test passes (vibe)', () => {
  it('AC1: at most 5 questions per round, each with options and a recommendation', async () => {
    const s = await askText();
    expect(existsSync(ASKING), 'references/asking.md').toBe(true);
    expect(s).toMatch(/≤ ?5 questions|at most 5 questions|up to 5 questions|5 questions per round/i);
    expect(s).not.toMatch(/≤ ?3 questions|at most 3 questions|up to 3 questions/i);
    expect(s).toMatch(/round/i);
    expect(s).toMatch(/options?/i);
    expect(s).toMatch(/recommend/i);
  });

  it('AC1: when an AC still cannot be written, a next round asks only about what remains, and says how many points remain', async () => {
    const s = await askText();
    expect(s).toMatch(/next round|another round|ask again|following round/i);
    expect(s).toMatch(/only[^.\n]*(remain|left|still)|(remain|left|still)[^.\n]*only/i);
    expect(s).toMatch(/how many[^.\n]*(remain|left|point)|(points?|questions?)[^.\n]*(remain|left)/i);
  });

  it('AC1: 3 rounds is the normal size; the old 5 rounds / 15 questions cap is gone', async () => {
    const t = await askText();
    expect(t).toMatch(/\b(3|three) rounds/i);
    expect(t).not.toMatch(/5 rounds|five rounds|15 questions/i);
  });

  it('AC1: no spec or plan is written while the test fails and rounds remain', async () => {
    const s = await askText();
    expect(s).toMatch(/(no|never|not)[^.\n]*(spec|plan)[^.\n]*(while|until|as long as)|(spec|plan)[^.\n]*only after|(while|until)[^.\n]*(fails?|unclear|still)[^.\n]*(no|never|not)[^.\n]*(spec|plan)/i);
  });

  it('AC2: still unclear after 3 rounds -> keep asking in rounds of at most 5; no silent recommendation', async () => {
    const t = await askText();
    const s = t;
    expect(s).toMatch(/(after|past|beyond)[^.\n]*(3|three) rounds[^.\n]*(keep|continue|still)[^.\n]*ask|(keep|continue)[^.\n]*ask[^.\n]*(until|ready test)/i);
    expect(s).toMatch(/never[^.\n]*(take|use|pick)[^.\n]*recommend|(take|use|pick)[^.\n]*recommend[^.\n]*never|not[^.\n]*silently/i);
    expect(t).not.toMatch(/After the last round take the recommendation/i);
  });

  it('AC1: a request too big for one part is split into small slices first; never ask what the tree or code answers', async () => {
    const s = await askText();
    expect(s).toMatch(/(too big|too large|big)[^.\n]*(split|slice)|(split|slice)[^.\n]*(too big|too large|big)/i);
    expect(s).toMatch(/never ask[^.\n]*(tree|code)|(tree|code)[^.\n]*answers?[^.\n]*never ask|not ask[^.\n]*(tree|code)/i);
  });
});

describe('AC2: dev mk-clarify and mk-debug keep the limits and add the no-plan-while-blocked rule', () => {
  it.each([CLARIFY, DEBUG])('AC2: %s keeps rounds of ≤ 5 (no total cap), options + recommendation + default', async (p) => {
    const t = await read(p);
    expect(t).toMatch(/≤ ?5/);
    expect(t).not.toMatch(/≤ ?17|\b17\b[^.\n]*total|total[^.\n]*\b17\b/);
    expect(t).toMatch(/recommend/i);
    expect(t).toMatch(/default/i);
    expect(t).toMatch(/never ask[^.\n]*(tree|code)|not ask[^.\n]*(tree|code)/i);
  });

  it('AC2: mk-clarify writes no requirements or plan while something still blocks and questions remain', async () => {
    expect(await read(CLARIFY)).toMatch(/(no|not|never)[^.\n]*(requirements|plan)[^.\n]*(while|until)[^.\n]*(block|unclear|open|remain)|(while|until)[^.\n]*(block|unclear)[^.\n]*(no|not|never)[^.\n]*(requirements|plan)/i);
  });

  it('AC2: mk-debug writes no bug.md while something still blocks and questions remain', async () => {
    expect(await read(DEBUG)).toMatch(/(no|not|never)[^.\n]*(bug\.md|plan)[^.\n]*(while|until)[^.\n]*(block|unclear|open|remain)|(while|until)[^.\n]*(block|unclear)[^.\n]*(no|not|never)[^.\n]*(bug\.md|plan)/i);
  });
});

describe('AC3: size, versions, check:skills', () => {
  it.skipIf(!HAS_VIBE)('AC9: mk-assist at most 5200 bytes (assist split AC6; was 85 lines), version bumped above 1.7.1', async () => {
    const t = await read(ASSIST);
    expect(Buffer.byteLength(t, 'utf8')).toBeLessThanOrEqual(5200);
    expect(atLeast(version(t), '1.7.2'), version(t)).toBe(true);
  });

  it('AC3: the dev skills are bumped (mk-clarify above 1.4.0, mk-debug above 1.3.1)', async () => {
    const c = version(await read(CLARIFY));
    const d = version(await read(DEBUG));
    expect(atLeast(c, '1.4.1') && c !== '1.4.0', c).toBe(true);
    expect(atLeast(d, '1.3.2'), d).toBe(true);
  });

  it('AC3: npm run check:skills passes', async () => {
    const r = await execa('npm', ['run', 'check:skills'], { cwd: repoPath('.'), reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, String(r.stderr).slice(-300)).toBe(0);
  });
});

describe('AC4: changeset', () => {
  it('AC4: one changeset for maestrokit and maestrokit-vibe, minor, plain text without internal IDs', async () => {
    // Released: the changeset moves from .changeset/ to .changeset/pre/.
    const pending = repoPath('.changeset/ask-rounds.md');
    const f = existsSync(pending) ? pending : repoPath('.changeset/pre/ask-rounds.md');
    expect(existsSync(f), '.changeset/ask-rounds.md (or under pre/)').toBe(true);
    const fm = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(await read(f));
    expect(fm?.[1]).toMatch(/^"maestrokit":\s*minor\s*$/m);
    expect(fm?.[1]).toMatch(/^"maestrokit-vibe":\s*minor\s*$/m);
    const body = fm?.[2] ?? '';
    expect(body.trim().length).toBeGreaterThan(20);
    expect(body).toMatch(/question/i);
    expect(body).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
