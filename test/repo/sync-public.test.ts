import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { hasRepoFile, REPO_ROOT } from '../helpers/temp.js';

// D250: scripts/sync-public.mjs copies the product part of the private repo to the public one.
// The script is private-repo only, so this block is skipped in the public copy.
const SCRIPT = 'scripts/sync-public.mjs';

const publicPaths = async (): Promise<string[]> => {
  const url = pathToFileURL(path.join(REPO_ROOT, ...SCRIPT.split('/'))).href;
  const mod = (await import(url)) as { PUBLIC_PATHS: string[] };
  return mod.PUBLIC_PATHS;
};

describe.skipIf(!hasRepoFile(SCRIPT))('sync-public PUBLIC_PATHS (D250)', () => {
  it('every public path exists in the repo', async () => {
    const missing = (await publicPaths()).filter((p) => !hasRepoFile(p.replace(/\/$/, '')));
    expect(missing).toEqual([]);
  });

  it('no internal path is public (docs/, .claude/, CLAUDE.md, the sync workflow and script)', async () => {
    const leaked = (await publicPaths()).filter(
      (p) =>
        p.startsWith('docs/') ||
        p.startsWith('.claude/') ||
        p === 'CLAUDE.md' ||
        p === 'scripts/' ||
        p === '.github/' ||
        p === '.github/workflows/' ||
        p === '.github/workflows/sync-public.yml' ||
        p === SCRIPT,
    );
    expect(leaked).toEqual([]);
  });
});
