import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasRepoFile, REPO_ROOT } from '../helpers/temp.js';

// AC8 (code map): skills name `where` for lookups and `check-structure` for placement.
const read = (rel: string): Promise<string> => readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');

describe('skills name where / check-structure (AC8)', () => {
  it.each([
    ['shared/mk-knowledge/SKILL.md', 'npx maestrokit where'],
    ['shared/mk-plan/SKILL.md', 'npx maestrokit where'],
    ['shared/mk-implement/SKILL.md', 'npx maestrokit check-structure'],
  ])('AC8: %s names `%s`', async (rel, text) => {
    expect(await read(rel)).toContain(text);
  });

  it.each(['shared/mk-knowledge/SKILL.md', 'shared/mk-plan/SKILL.md', 'shared/mk-implement/SKILL.md'])(
    'AC8: %s does not send the agent to grep for lookups or placement',
    async (rel) => {
      expect(await read(rel)).not.toMatch(/\bgrep\b/);
    },
  );
});

// Internal twins exist only in the private repo: skipped in the public copy.
describe.skipIf(!hasRepoFile('.claude/skills'))('internal twins name where / check-structure (AC8)', () => {
  it.each([
    ['docs/dev/steps/knowledge/SKILL.md', 'node dist/cli.js where'],
    ['docs/dev/steps/plan/SKILL.md', 'node dist/cli.js where'],
    ['docs/dev/steps/implement/SKILL.md', 'node dist/cli.js check-structure'],
  ])('AC8: internal twin %s names `%s`', async (rel, text) => {
    expect(await read(rel)).toContain(text);
  });

  it.each(['docs/dev/steps/knowledge/SKILL.md', 'docs/dev/steps/plan/SKILL.md', 'docs/dev/steps/implement/SKILL.md'])(
    'AC8: %s does not send the agent to grep for lookups or placement',
    async (rel) => {
      expect(await read(rel)).not.toMatch(/\bgrep\b/);
    },
  );
});
