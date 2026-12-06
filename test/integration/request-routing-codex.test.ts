import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { bodyOf, COMMAND_REF, initAgents } from '../helpers/codex.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { removeDir } from '../helpers/temp.js';

// Request routing on Codex: the installed `$mk-feat` / `$mk-fix` flow text names the other flow as `$mk-…`
// and the backlog (BR1–BR5 through the existing rewrite; AC7).

let savedCeiling: string | undefined;
beforeAll(() => {
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = realpathSync(os.tmpdir());
});
afterAll(() => {
  if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
  else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
});

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function codexProject(): Promise<ProjectSetup> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  await initAgents(s.projectDir, ['codex']);
  return s;
}
const flowBody = async (s: ProjectSetup, flow: string): Promise<string> =>
  bodyOf(await readFile(path.join(s.projectDir, '.agents', 'skills', flow, 'SKILL.md'), 'utf8'));
const lineWith = (text: string, ...res: RegExp[]): string | undefined => text.split('\n').find((l) => res.every((re) => re.test(l)));

describe('init --agent codex: routing text in the flows (AC7)', () => {
  it('AC7: installed $mk-feat names the switch to `$mk-fix`, no `/mk-` command left', async () => {
    const body = await flowBody(await codexProject(), 'mk-feat');
    expect(lineWith(body, /\$mk-fix\b/, /\bswitch\b/i)).toBeDefined();
    expect(COMMAND_REF.test(body)).toBe(false);
  });

  it('AC7: installed $mk-fix names the switch to `$mk-feat`', async () => {
    const body = await flowBody(await codexProject(), 'mk-fix');
    expect(lineWith(body, /\$mk-feat\b/, /\bswitch\b/i)).toBeDefined();
    expect(COMMAND_REF.test(body)).toBe(false);
  });

  it('AC7: installed $mk-feat names .maestrokit/backlog.md', async () => {
    expect(await flowBody(await codexProject(), 'mk-feat')).toContain('.maestrokit/backlog.md');
  });
});
