import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readmePart } from '../helpers/readme.js';
import { REPO_ROOT } from '../helpers/temp.js';

// README: install and update with npx only (`npx maestrokit@beta init` / `update`), nothing added to the project.

const readme = async (): Promise<string> => (await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8')).replace(/\r\n/g, '\n');

/** The text of the `## <title>` section or `<details>` block whose title starts with `title`. */
async function section(title: string): Promise<string> {
  const s = readmePart(await readme(), title);
  expect(s, `no "${title}" section`).not.toBe('');
  return s;
}

/** Lines inside ``` blocks of `text` (the commands the reader runs). */
function commandLines(text: string): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('```')) inBlock = !inBlock; // fences may be indented under a list item
    else if (inBlock) out.push(line.trim());
  }
  return out;
}

describe('README — install and update with npx', () => {
  it('AC1: Install runs npx maestrokit@beta init, with no npm i -D / npm i -g install step', async () => {
    const install = await section('Quick start');
    const commands = commandLines(install);
    expect(commands).toContain('npx maestrokit@beta init');
    for (const line of commands) expect(line).not.toMatch(/^npm (i|install) (-D|-g|--save-dev|--global)\b.*maestrokit/);
  });

  it('AC1: Update runs npx maestrokit@beta update and no longer reinstalls the package first', async () => {
    const update = await section('Update and remove');
    const commands = commandLines(update);
    expect(commands).toContain('npx maestrokit@beta update');
    expect(update).not.toMatch(/npm i(nstall)? (-D|-g)[^\n]*maestrokit/);
  });

  it('AC1: Install notes that a global or dev-dependency copy also works, but npx maestrokit then runs it, so keep it on the same version', async () => {
    const install = await section('Install options');
    const note = install.split('\n').find((l) => /global/i.test(l) && /dev[- ]dependency/i.test(l));
    expect(note, 'no line naming a global and a dev-dependency copy').toBeDefined();
    expect(note).toContain('npx maestrokit');
    expect(note).toMatch(/same version/i);
  });
});
