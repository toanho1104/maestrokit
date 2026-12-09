import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeRepo } from '../helpers/detect-repo.js';
import { exists, makeTempDir, removeDir } from '../helpers/temp.js';
import { HAS_VIBE, runVibe, VIBE_ROOT } from './helpers.js';

// Next.js core skill in the vibe edition: the tech copy has it and vibe installs it the same way (AC4). Skipped without packages/vibe.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const REL = ['tech', 'frameworks', 'nextjs', 'nextjs-core', 'SKILL.md'];

describe.skipIf(!HAS_VIBE)('AC4: nextjs-core in the vibe edition', () => {
  it('AC4: the vibe tech copy holds the same text as the dev package', async () => {
    const vibe = path.join(VIBE_ROOT, ...REL);
    expect(existsSync(vibe)).toBe(true);
    const dev = await readFile(path.join(VIBE_ROOT, '..', 'dev', ...REL), 'utf8');
    expect((await readFile(vibe, 'utf8')).replace(/\r\n/g, '\n')).toBe(dev.replace(/\r\n/g, '\n'));
  });

  it('AC4: vibe `skills add nextjs-core` installs it', async () => {
    const r0 = await makeRepo({
      'package.json': `${JSON.stringify({ name: 'web', private: true, dependencies: { next: '16.5.1', react: '19.0.0' } }, null, 2)}\n`,
      'app/page.tsx': 'export default function Page() { return null; }\n',
    });
    const home = await makeTempDir('mk-home-');
    cleanup.push(r0.root, home);
    const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: r0.root };
    const init = await runVibe(['init'], r0.dir, env);
    expect(init.exitCode, init.stderr).toBe(0);
    const r = await runVibe(['skills', 'add', 'nextjs-core'], r0.dir, env);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(r0.dir, '.claude', 'skills', 'nextjs-core', 'SKILL.md'))).toBe(true);
  });
});
