import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { frontmatterOf } from '../helpers/content.js';
import { fileAt } from '../helpers/repo-root.js';
import { hasRepoFile } from '../helpers/temp.js';

// script-fixes BR7 / AC10: skills name `stale <modules>` and the baseline reuse.
const read = async (rel: string): Promise<string> => (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}
const version = (text: string): number[] => (/^version:\s*(\S+)/m.exec(frontmatterOf(text) ?? '')?.[1] ?? '').split('.').map(Number);

describe('mk-knowledge lookup names the modules (script-fixes BR7, AC10)', () => {
  it('AC10: Lookup starts with `npx maestrokit stale <modules the task touches>`', async () => {
    const lookup = section(await read('shared/mk-knowledge/SKILL.md'), 'Lookup');
    expect(lookup).toContain('npx maestrokit stale <modules the task touches>');
  });

  it('AC10: Lookup says plain `stale` when the modules are not known', async () => {
    const lookup = section(await read('shared/mk-knowledge/SKILL.md'), 'Lookup');
    expect(lookup).toMatch(/plain `(npx maestrokit )?stale`/);
  });

  it('AC10: mk-knowledge version bumped (minor) from 1.4.0 → >= 1.5.0', async () => {
    const [major, minor] = version(await read('shared/mk-knowledge/SKILL.md'));
    expect(major).toBe(1);
    expect(minor).toBeGreaterThanOrEqual(5);
  });
});

describe('mk-feat step 0 says the baseline is reused (script-fixes BR7, AC10)', () => {
  it('AC10: step 0 says the baseline is reused when nothing changed', async () => {
    const step0 = section(await read('commands/mk-feat.md'), '0');
    expect(step0).toMatch(/reused/i);
    expect(step0).toMatch(/commit/i);
  });

  it('AC10 (Q2 a): step 0 says to delete `.maestrokit/verify-baseline.json` to record again', async () => {
    const step0 = section(await read('commands/mk-feat.md'), '0');
    expect(step0).toMatch(/delete `\.maestrokit\/verify-baseline\.json`/i);
  });
});

// Internal twin exists only in the private repo: skipped in the public copy.
// Gate re-pointed for the vibe flow: `.claude/commands/feat.md` is deleted.
describe.skipIf(!hasRepoFile('docs/dev/steps/knowledge/SKILL.md'))('internal knowledge twin (script-fixes BR7, AC10)', () => {
  it('AC10: Lookup starts with `stale` + the modules the task touches, on docs/dev/knowledge', async () => {
    const lookup = section(await read('docs/dev/steps/knowledge/SKILL.md'), 'Lookup');
    expect(lookup).toMatch(/node packages\/dev\/dist\/cli\.js stale[^\n`]*<modules the task touches>/);
    expect(lookup).toContain('--knowledge docs/dev/knowledge');
  });
});
