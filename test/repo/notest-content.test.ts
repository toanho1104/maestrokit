import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/temp.js';

// lean /mk-feat-notest report: /mk-feat-notest writes and suggests no tests or manual checks.
const read = async (): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, 'commands', 'mk-feat-notest.md'), 'utf8')).replace(/\r\n/g, '\n');

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}
const linesWith = (text: string, re: RegExp): string[] => text.split('\n').filter((l) => re.test(l));
const NEG = /\b(no|never|not|don't|do not|nor)\b/i;

describe('mk-feat-notest.md lean report (notest-lean-report)', () => {
  it('AC1: has no Self-check step', async () => {
    expect(await read()).not.toMatch(/self-check/i);
  });

  it('AC1: says steps 3 and 5 are `skipped`', async () => {
    expect(await read()).toMatch(/steps? 3 and 5[^\n]*`skipped`/i);
  });

  it('AC2: forbids writing or suggesting tests', async () => {
    const text = await read();
    expect(linesWith(text, /\b(suggest|propose)/i).some((l) => /tests?\b/i.test(l) && NEG.test(l))).toBe(true);
  });

  it('AC2: forbids manual check steps (in status.md and the report)', async () => {
    const hits = linesWith(await read(), /manual/i).filter((l) => NEG.test(l));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((l) => /status\.md/.test(l) && /report/i.test(l))).toBe(true);
  });

  // Changed in stack-free core (AC7, BR6): the testing skill is named by its `*-testing` pattern.
  it('AC2: names mk-test and the `*-testing` skill as not loaded', async () => {
    const hits = linesWith(await read(), /mk-test\b/).filter((l) => l.includes('*-testing'));
    expect(hits.some((l) => /\bnot\b[^\n]*load|load[^\n]*\bnot\b|never load|don't load/i.test(l))).toBe(true);
  });

  it('AC3: step 0 records the baseline and step 4 ends with `npx maestrokit verify`', async () => {
    const text = await read();
    expect(linesWith(text, /step 0/i).join('\n')).toContain('npx maestrokit verify --save-baseline');
    expect(linesWith(text, /step 4/i).join('\n')).toMatch(/`npx maestrokit verify`/);
  });

  it('AC4: `## Report` lists the parts in BR4 order', async () => {
    const report = section(await read(), 'Report');
    const parts = [/⚠ NO NEW TESTS \(\/mk-feat-notest\)/, /result/i, /AC<n> → <files>/, /\bverify\b/i, /follow-ups/i, /suggested commit/i];
    // each part must be found after the previous one
    let from = 0;
    const missing: string[] = [];
    for (const re of parts) {
      const i = report.slice(from).search(re);
      if (i === -1) missing.push(String(re));
      else from += i + 1;
    }
    expect(missing).toEqual([]);
  });

  it('AC4: the report has no AC → test table and no "usual report"', async () => {
    const text = await read();
    expect(text).not.toMatch(/usual report/i);
    expect(section(text, 'Report')).not.toMatch(/AC → test|how (you|each AC was) checked/i);
  });

  it('AC5: limits `⚠ NOT VERIFIED` to verify not running or new failures', async () => {
    const text = await read();
    const hits = linesWith(text, /⚠ NOT VERIFIED/);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((l) => /verify/i.test(l.replace('⚠ NOT VERIFIED', '')) && /new failure/i.test(l))).toBe(true);
    expect(text).not.toMatch(/device/i);
  });
});
