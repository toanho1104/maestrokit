import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { readmePart } from '../helpers/readme.js';
import { fileAt } from '../helpers/repo-root.js';
import { hasRepoFile } from '../helpers/temp.js';

// Codex support — docs (BR8, AC8). The changeset is checked in step 5 review (it is consumed at release).

const read = async (rel: string): Promise<string> => (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');
/** Text of the `## <title>` section or `<details>` block titled exactly `title`. */
const section = (text: string, title: string): string => readmePart(text, title, true);
const PRIVATE = hasRepoFile('docs/overview.md'); // docs/ is not in the public copy

describe('Codex docs (AC8, BR8)', () => {
  it('AC8: README has a "Codex (experimental)" section — the init choice, $ commands, the tested Codex version, the limits', async () => {
    const s = section(await read('README.md'), 'Codex (experimental)');
    expect(s).not.toBe('');
    for (const needle of ['--agent', '$mk-feat', '$mk-learn-shallow', '$mk-learn-deep', '0.173.0-alpha.4.1', 'not independent']) expect(s, needle).toContain(needle);
  });

  it.skipIf(!PRIVATE)('AC8: docs/overview.md has a table row for Codex', async () => {
    const rows = (await read('docs/overview.md')).split('\n').filter((l) => l.startsWith('|'));
    expect(rows.some((l) => l.includes('Codex'))).toBe(true);
  });

  it.skipIf(!PRIVATE)('AC8: docs/codex-test-checklist.md covers init, a $mk-feat round, the tester spawn, $mk-learn, update, uninstall', async () => {
    const t = await read('docs/codex-test-checklist.md');
    for (const needle of ['init', '$mk-feat', 'tester', '$mk-learn', 'update', 'uninstall']) expect(t, needle).toContain(needle);
  });
});
