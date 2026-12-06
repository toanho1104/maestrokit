import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/temp.js';

// README: init needs git, the learn step, the approval prompts the flows trigger (AC8, BR7).

const readme = async (): Promise<string> => (await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8')).replace(/\r\n/g, '\n');

describe('README — init, learn step, approval prompts (AC8, BR7)', () => {
  it('AC8: init needs a git repository (git init), no longer "recommended"', async () => {
    const text = await readme();
    expect(text).toContain('git init');
    expect(text).not.toMatch(/git repository[^\n]*recommended/i);
  });

  it('AC8: names `--learn` with deep, shallow and skip', async () => {
    const text = await readme();
    expect(text).toContain('--learn');
    for (const mode of ['deep', 'shallow', 'skip']) expect(text, mode).toMatch(new RegExp(`--learn[^\\n]*\\b${mode}\\b|\\b${mode}\\b[^\\n]*--learn`));
  });

  it('AC8: explains the approval prompts (Codex asks to run `npx maestrokit verify --save-baseline` outside the sandbox) and recommends accepting them', async () => {
    const text = await readme();
    expect(text).toContain('npx maestrokit verify --save-baseline');
    expect(text).toMatch(/approval prompts?/i);
    expect(text).toMatch(/sandbox/i);
    expect(text).toMatch(/\baccept/i);
  });
});
