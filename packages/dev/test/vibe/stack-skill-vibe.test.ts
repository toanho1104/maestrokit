import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeRepo, type DetectRepo } from '../helpers/detect-repo.js';
import { removeDir } from '../helpers/temp.js';
import { HAS_VIBE, runVibe, VIBE_ROOT } from './helpers.js';

// Vibe edition: the mk-stack-skill copy, mk-learn and the notice wording. Skipped when packages/vibe is absent.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const text = async (rel: string): Promise<string> => (await readFile(path.join(VIBE_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';

describe.skipIf(!HAS_VIBE)('AC2: mk-stack-skill in the vibe edition', () => {
  it('AC2: the vibe package holds the same text as the dev package, at most 50 lines, with a version', async () => {
    const vibe = await text('shared/mk-stack-skill/SKILL.md');
    const dev = await readFile(path.join(VIBE_ROOT, '..', 'dev', 'shared', 'mk-stack-skill', 'SKILL.md'), 'utf8');
    expect(vibe.replace(/\r\n/g, '\n')).toBe(dev.replace(/\r\n/g, '\n'));
    expect(vibe.replace(/\n$/, '').split('\n').length).toBeLessThanOrEqual(50);
    expect(frontmatter(vibe)).toMatch(/^version: \d+\.\d+\.\d+$/m);
  });

  it('AC2: shared-content.json lists the folder', async () => {
    const list = JSON.parse(await readFile(path.join(VIBE_ROOT, 'shared-content.json'), 'utf8')) as string[];
    expect(list.map((p) => p.replace(/\/+$/, ''))).toContain('shared/mk-stack-skill');
    expect(existsSync(path.join(VIBE_ROOT, 'shared', 'mk-stack-skill', 'SKILL.md'))).toBe(true);
  });
});

describe.skipIf(!HAS_VIBE)('AC4: vibe mk-learn', () => {
  it('AC4: runs detect --json, follows mk-stack-skill without asking, and tells the user one plain line', async () => {
    const t = await text('shared/mk-learn/SKILL.md');
    expect(t).toContain('npx maestrokit-vibe detect --json');
    expect(t).toMatch(/uncovered/);
    expect(t).toContain('mk-stack-skill');
    expect(t).toMatch(/without asking/i);
    expect(t).toMatch(/remove them/);
  });

  it('AC4: the version is bumped past 1.0.0', async () => {
    expect(frontmatter(await text('shared/mk-learn/SKILL.md'))).not.toMatch(/^version: 1\.0\.0$/m);
  });
});

describe.skipIf(!HAS_VIBE)('AC1: vibe detect notice', () => {
  it('AC1: names the assistant as the one who writes the skills and the three options', async () => {
    const files: Record<string, string> = { 'pyproject.toml': '[project]\nname = "x"\n' };
    for (let i = 0; i < 8; i++) files[`app/f${String(i)}.py`] = 'x = 1\n';
    const r0: DetectRepo = await makeRepo(files);
    cleanup.push(r0.root);
    const r = await runVibe(['detect'], r0.dir);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('1. skip (not recommended)');
    expect(r.stdout).toContain('2. recommended: the assistant, at your first request writes python-core and python-testing from the official docs and your code');
    expect(r.stdout).toContain('3. add an outside skill to your agent\'s skills folder (README: "Your own skills and other stacks")');
  });
});
