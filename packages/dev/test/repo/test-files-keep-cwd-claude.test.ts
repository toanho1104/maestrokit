import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { listTree, makeTempDir, removeDir } from '../helpers/temp.js';
import { repoPath } from '../helpers/repo-root.js';

// A test file must never delete the working directory's own `.claude/` (the repo's, when run from the repo root).
// Honest reproduction without risking the repo: run the test file in a child vitest whose cwd is a sandbox
// that holds a `.claude/` folder, and compare the sandbox tree before and after.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const VITEST = repoPath('node_modules/vitest/vitest.mjs');
const DEV_ROOT = repoPath('packages/dev');

async function sandbox(): Promise<string> {
  const dir = await makeTempDir('mk-cwd-claude-');
  cleanup.push(dir);
  for (const [rel, text] of [['.claude/settings.json', '{}\n'], ['.claude/agents/a.md', 'a\n'], ['.claude/skills/s/SKILL.md', 's\n']] as const) {
    await mkdir(path.dirname(path.join(dir, ...rel.split('/'))), { recursive: true });
    await writeFile(path.join(dir, ...rel.split('/')), text);
  }
  return dir;
}

describe.skipIf(!existsSync(VITEST))('AC1: running a test file leaves the working directory\'s .claude/ unchanged', () => {
  it('AC1: claude-settings-ours.test.ts run with cwd = a sandbox leaves the sandbox .claude/ as it was', async () => {
    const dir = await sandbox();
    const before = await listTree(path.join(dir, '.claude'));
    expect(before.length).toBeGreaterThan(0);
    const r = await execa(process.execPath, [VITEST, 'run', 'test/unit/claude-settings-ours.test.ts', '--root', DEV_ROOT, '--reporter=dot'], { cwd: dir, reject: false });
    expect(r.exitCode, String(r.stdout).slice(-300)).toBe(0);
    expect(existsSync(path.join(dir, '.claude')), 'the sandbox .claude/ still exists').toBe(true);
    expect(await listTree(path.join(dir, '.claude'))).toEqual(before);
  });
});
