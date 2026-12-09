import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { fileAt } from '../helpers/repo-root.js';
import { hasRepoFile } from '../helpers/temp.js';

const read = (rel: string): Promise<string> => readFile(fileAt(rel), 'utf8');

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

describe('skills name the scripts (BR7, AC8)', () => {
  it.each(['shared/mk-implement/SKILL.md', 'agents/tester/skills/mk-test/SKILL.md', 'commands/mk-feat.md'])('AC8: %s uses `npx maestrokit verify`', async (rel) => {
    expect(await read(rel)).toContain('npx maestrokit verify');
  });

  it('AC8: mk-knowledge lookup starts with `npx maestrokit stale` and has no git hash-object', async () => {
    const lookup = section(await read('shared/mk-knowledge/SKILL.md'), 'Lookup');
    expect(lookup).toContain('npx maestrokit stale');
    expect(lookup).not.toContain('git hash-object');
  });

});

// Internal twins exist only in the private repo: skipped in the public copy.
describe.skipIf(!hasRepoFile('.claude/skills'))('internal twins name the scripts (BR7, AC8)', () => {
  // Vibe flow: .claude/commands/feat.md is gone.
  it.each(['docs/dev/steps/implement/SKILL.md', 'docs/dev/steps/test/SKILL.md'])('AC8: internal twin %s uses `node packages/dev/dist/cli.js verify`', async (rel) => {
    expect(await read(rel)).toContain('node packages/dev/dist/cli.js verify');
  });

  it('AC8: internal knowledge twin lookup uses `stale --knowledge docs/dev/knowledge`', async () => {
    const lookup = section(await read('docs/dev/steps/knowledge/SKILL.md'), 'Lookup');
    // script-fixes BR7: module names may sit between `stale` and `--knowledge`
    expect(lookup).toMatch(/node packages\/dev\/dist\/cli\.js stale\b[^\n]*--knowledge docs\/dev\/knowledge/);
  });
});
