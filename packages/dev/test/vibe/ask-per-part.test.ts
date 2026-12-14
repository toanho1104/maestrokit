import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { assistAll } from './assist-text.js';
import { HAS_VIBE } from './helpers.js';

// Vibe asks per part: 5 questions per round, every plan part asked about before its spec. Key-word checks, so the wording can change.
const read = async (p: string): Promise<string> => (await readFile(p, 'utf8')).replace(/\r\n/g, '\n');
const ASSIST = repoPath('packages/vibe/shared/mk-assist/SKILL.md');
const NOTES = repoPath('packages/vibe/shared/mk-notes/SKILL.md');
// The asking details moved out of mk-assist into references (asking, layouts, chain); a missing file reads as ''.
const REF = (n: string): string => repoPath(`packages/vibe/shared/mk-assist/references/${n}`);
const readOr = async (p: string): Promise<string> => (existsSync(p) ? read(p) : '');
// The skill and every file of its references/ (asking, layouts, chain, and the run, spec, fast-path, go-back files after the split).
const askText = (): Promise<string> => Promise.resolve(assistAll());
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const version = (t: string): string => /^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '0.0.0';
const atLeast = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

describe.skipIf(!HAS_VIBE)('mk-assist: questions per round and per part (vibe)', () => {
  it('AC1: the old 3-question rounds, 5 rounds / 15 questions and "take the recommendation" cap are gone from every vibe file', async () => {
    for (const f of [ASSIST, NOTES, REF('asking.md')]) {
      const t = await readOr(f);
      expect(t, f).not.toMatch(/(≤ ?3|at most 3|up to 3) questions/i);
      expect(t, f).not.toMatch(/5 rounds|five rounds|15 questions/i);
      expect(t, f).not.toMatch(/After the last round take the recommendation/i);
    }
  });

  it('AC2: after 3 rounds the assistant says how many points remain and keeps asking until the ready test passes', async () => {
    const s = await askText();
    expect(s).toMatch(/(how many|number of)[^.\n]*(point|question)[^.\n]*(remain|left|still)|(remain|left|still)[^.\n]*how many/i);
    expect(s).toMatch(/(keep|continue)[^.\n]*ask|ask[^.\n]*(until|keep)/i);
    expect(s).toMatch(/until[^.\n]*(ready test|passes|clear)/i);
  });

  it('AC3: before the first round every unclear point is listed, numbered, in one short list; each round opens with what remains', async () => {
    const s = await askText();
    expect(s).toMatch(/(list|lists)[^.\n]*(every|all|each)[^.\n]*(unclear|open)[^.\n]*point|(every|all)[^.\n]*(unclear|open) points?[^.\n]*list/i);
    expect(s).toMatch(/numbered/i);
    expect(s).toMatch(/before the first round|first round/i);
    expect(s).toMatch(/(each|every|next) round[^.\n]*(open|start|begin)[^.\n]*(remain|left)/i);
  });

  it('AC4: (assumed) names what the assistant chose; the user is asked only about what is costly to undo or changes the scope', async () => {
    const s = await askText();
    expect(s).toMatch(/\(assumed\)|named as chosen|chosen for you/i);
    expect(s).toMatch(/(naming|name|structure|librar)/i);
    expect(s).toMatch(/costly to undo|hard to undo|changes the scope|scope/i);
    expect(s).not.toMatch(/whatever the user sees or does[^\n]*must be asked/i);
  });

  it('AC5: a plan row holds only what the user said; each draft row names how many points are still unclear', async () => {
    const t = await askText();
    expect(t).toMatch(/(plan row|row)[^.\n]*(only|nothing but)[^.\n]*(user (said|answered|gave)|said or answered)|(only|nothing but)[^.\n]*(user (said|answered|gave)|said or answered)[^.\n]*row/i);
    expect(t).toMatch(/no guess/i);
    expect(t).toMatch(/draft[^.\n]*(how many|number of|count)[^.\n]*(unclear|point|question)|(how many|number of)[^.\n]*points?[^.\n]*draft/i);
    expect(t).toMatch(/\d+ points? to ask/i);
  });

  it('AC6: a draft part becomes ready and gets a spec only after its own question rounds; also at a go for the next part', async () => {
    const t = await askText();
    expect(t).toMatch(/draft[^.\n]*(ready|spec)[^.\n]*(only after|after its own|its own)[^.\n]*(round|question)|(its own|own)[^.\n]*(question )?rounds?[^.\n]*(draft|ready|spec)/i);
    expect(t).toMatch(/next part/i);
    expect(t).toMatch(/(next part)[^.\n]*(own|ask|round|draft)|(own|ask|round|draft)[^.\n]*(next part)/i);
  });

  it('AC7: the plan summary says which part was fully asked about and that the other parts are asked about before they start', async () => {
    const t = await askText();
    expect(t).toMatch(/summary[^.\n]*(which part|the part)[^.\n]*(asked|clear)|(which part|the part)[^.\n]*(fully )?asked about/i);
    expect(t).toMatch(/other parts[^.\n]*(asked|ask)[^.\n]*before|before they start/i);
  });
});

describe.skipIf(!HAS_VIBE)('mk-notes plan table: unclear points on a draft row', () => {
  it('AC8: the plan table documents a short note of the unclear points on a draft row', async () => {
    const t = await read(NOTES);
    expect(t).toMatch(/draft[^.\n]*(unclear|point|to ask)|(unclear|point)[^.\n]*draft/i);
    expect(t).toMatch(/\d+ points? to ask|points? (still )?(unclear|to ask)/i);
  });
});

describe.skipIf(!HAS_VIBE)('size, versions, changeset', () => {
  it('AC9: mk-assist is at most 5200 bytes (assist split AC6; was 85 lines and 9400 bytes); versions bumped; mk-notes bumped', async () => {
    const t = await read(ASSIST);
    // A fixed cap (the details live in references/), so no git history is needed (a clone may hold one branch only).
    const size = Buffer.byteLength(t, 'utf8');
    expect(size, `${size} bytes`).toBeLessThanOrEqual(5200);
    expect(atLeast(version(t), '1.7.3'), version(t)).toBe(true);
    // mk-notes gains the `stopped` plan state, so its version moves again.
    expect(atLeast(version(await read(NOTES)), '1.0.2'), version(await read(NOTES))).toBe(true);
  });

  it('AC9: npm run check:skills reports no problems', async () => {
    const r = await execa('npm', ['run', 'check:skills'], { cwd: repoPath('.'), reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, String(r.stderr).slice(-300)).toBe(0);
  });

  it('AC10: one changeset: maestrokit-vibe patch only (dev edition untouched), plain words, no internal IDs', async () => {
    const dirs = [repoPath('.changeset'), repoPath('.changeset/pre')];
    const hits: { f: string; fm: string; body: string }[] = [];
    for (const d of dirs) {
      if (!existsSync(d)) continue;
      for (const n of readdirSync(d).filter((x) => x.endsWith('.md') && x !== 'README.md')) {
        const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(await read(`${d}/${n}`));
        if (m && /^"maestrokit-vibe":\s*patch\s*$/m.test(m[1] ?? '') && /\b(5|five) questions/i.test(m[2] ?? '')) hits.push({ f: n, fm: m[1] ?? '', body: m[2] ?? '' });
      }
    }
    expect(hits, 'a changeset for maestrokit-vibe (patch) mentioning 5 questions per round').toHaveLength(1);
    const c = hits[0]!;
    expect(c.fm).not.toMatch(/^"maestrokit":/m);
    expect(c.body.trim().length).toBeGreaterThan(20);
    expect(c.body).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
