import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readmePart } from '../helpers/readme.js';
import { REPO_ROOT } from '../helpers/temp.js';

// Agent polish — README tester model notes (BR4, AC4).
const readme = async (): Promise<string> => (await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8')).replace(/\r\n/g, '\n');

/** The text of a `## ` section or `<details>` block whose title starts with `heading`. */
const section = (text: string, heading: string): string => readmePart(text, heading);

describe('README tester model (AC4, BR4)', () => {
  it.each([
    ['Google Antigravity', '.agents/agents/mk-tester.md', ['inherit', 'flash', 'pro']],
    ['Cursor', '.cursor/agents/mk-tester.md', ['inherit', 'model ID']],
  ])('AC4: the %s section names `model:` in the subagent file and its values', async (heading, file, values) => {
    const s = section(await readme(), heading);
    expect(s).not.toBe('');
    expect(s).toContain('model:');
    expect(s).toContain(file);
    for (const v of values) expect(s, v).toContain(v);
  });

  it('AC4: the testerModel line names Claude Code and Codex', async () => {
    const line = (await readme()).split('\n').find((l) => l.includes('testerModel: inherit')) ?? '';
    expect(line).not.toBe('');
    expect(line).toContain('Claude Code');
    expect(line).toContain('Codex');
  });
});
