import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { frontmatterOf } from '../helpers/content.js';
import { REPO_ROOT } from '../helpers/temp.js';

// spec 2026-11-30-verify-baseline, BR10 / AC12: product docs use the verify baseline.
const read = async (rel: string): Promise<string> => (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}
const version = (text: string): string | undefined => /^version:\s*(\S+)/m.exec(frontmatterOf(text) ?? '')?.[1];

describe('product docs mention the verify baseline (BR10, AC12)', () => {
  it('AC12: mk-feat.md step 0 runs `npx maestrokit verify --save-baseline`', async () => {
    expect(section(await read('commands/mk-feat.md'), '0')).toContain('npx maestrokit verify --save-baseline');
  });

  it('AC12: mk-feat.md report lists pre-existing counts under follow-ups', async () => {
    const report = section(await read('commands/mk-feat.md'), 'Report');
    expect(report).toMatch(/pre-existing/i);
  });

  it('AC12: mk-feat-notest.md mentions the baseline', async () => {
    expect(await read('commands/mk-feat-notest.md')).toMatch(/baseline/i);
  });

  it.each([
    ['shared/mk-implement/SKILL.md', '1.3.0'],
    ['agents/tester/skills/mk-test/SKILL.md', '1.2.0'],
  ])('AC12: %s mentions the baseline / pre-existing failures and is version >= %s', async (rel, v) => {
    const text = await read(rel);
    expect(text).toMatch(/baseline/i);
    expect(text).toMatch(/pre-existing/i);
    // >= not ===: later flows bump skills again (D207); same as TEST-DISPUTE D1 of spec 2026-12-01-flutter-content
    const parts = (x: string | undefined): number[] => (x ?? '').split('.').map(Number);
    const [a, b] = [parts(version(text)), parts(v)];
    expect(a).toHaveLength(3);
    const cmp = a[0] !== b[0] ? a[0]! - b[0]! : a[1] !== b[1] ? a[1]! - b[1]! : a[2]! - b[2]!;
    expect(cmp, `version ${a.join('.')} < ${v}`).toBeGreaterThanOrEqual(0);
  });

  it('BR10: mk-implement says pre-existing failures are never fixed', async () => {
    const text = await read('shared/mk-implement/SKILL.md');
    expect(text).toMatch(/pre-existing[^\n]*(never|do not|don't) fix|(never|do not|don't) fix[^\n]*pre-existing/i);
  });
});
