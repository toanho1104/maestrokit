import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { fileAt, hasRootFile, repoPath } from '../helpers/repo-root.js';
import { exists, REPO_ROOT } from '../helpers/temp.js';
import path from 'node:path';
import { readFile, readdir } from 'node:fs/promises';

const run = promisify(execFile);

// AC1, AC2, AC5 (README is excluded from the AC2 grep: AC5 requires one -notest mention there): the -notest commands are renamed to -fast (CHANGELOG.md and released changesets keep the old name: history).
const SHIPPED = ['commands', 'agents', 'rules', 'shared', 'tech', 'docs/overview.md', 'src'];

describe('the -fast rename (AC1, AC2, AC5)', () => {
  it.each(['mk-feat-fast', 'mk-fix-fast'])('AC1: commands/%s.md exists and its old -notest file is gone', async (name) => {
    expect(await exists(path.join(REPO_ROOT, 'commands', `${name}.md`))).toBe(true);
    expect(await exists(path.join(REPO_ROOT, 'commands', `${name.replace('-fast', '-notest')}.md`))).toBe(false);
  });

  it.each(['mk-feat-fast', 'mk-fix-fast'])('AC1: %s.md names itself, not the old command', async (name) => {
    const text = await readFile(path.join(REPO_ROOT, 'commands', `${name}.md`), 'utf8');
    expect(text).toContain(`/${name}`);
    expect(text).not.toContain('notest');
  });

  it('AC2: no shipped file mentions "notest"', async () => {
    // docs/ is not in the public copy: there the scan covers the shipped package folders only.
    const checklists = hasRootFile('docs') ? (await readdir(repoPath('docs'))).filter((f) => f.endsWith('-checklist.md')).map((f) => `docs/${f}`) : [];
    const targets = [...SHIPPED, ...checklists].filter((rel) => !rel.startsWith('docs/') || hasRootFile(rel));
    if (hasRootFile('docs')) expect(targets).toHaveLength(SHIPPED.length + checklists.length);
    const { stdout } = await run('grep', ['-rn', 'notest', ...targets.map(fileAt)], { cwd: REPO_ROOT }).catch((e: { code?: number; stdout?: string }) => {
      if (e.code === 1) return { stdout: '' };
      throw e;
    });
    expect(stdout.split('\n').filter(Boolean)).toEqual([]);
  });

  it('AC5: README says once that -fast was -notest before 0.1.0-beta.3', async () => {
    const lines = (await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8')).split('\n').filter((l) => /-notest/.test(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/-fast/);
    expect(lines[0]).toContain('0.1.0-beta.3');
  });
});
