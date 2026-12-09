import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/temp.js';

// README: switching agents is `update --agent`, no longer "uninstall, then init".

const readme = async (): Promise<string> => (await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8')).replace(/\r\n/g, '\n');

describe('README — switch agents with update --agent', () => {
  it('no longer tells the reader to uninstall, then init to switch or add agents', async () => {
    const text = await readme();
    expect(text).not.toMatch(/uninstall`?,? then `?init/i);
  });

  it('"To switch agents" points to maestrokit update --agent', async () => {
    const line = (await readme()).split('\n').find((l) => /to switch agents/i.test(l));
    expect(line).toBeDefined();
    expect(line).toMatch(/update --agent/);
  });

  it('the Commands table lists update with --agent', async () => {
    const row = (await readme()).split('\n').find((l) => /^\| `npx maestrokit(@beta)? update\b/.test(l));
    expect(row).toBeDefined();
    expect(row).toContain('--agent');
  });

  it('the Update section says .maestrokit/ (knowledge, specs) is kept when the agents change', async () => {
    const text = await readme();
    expect(text).toMatch(/update --agent[^\n]*(\.maestrokit\/|knowledge)/);
  });
});
