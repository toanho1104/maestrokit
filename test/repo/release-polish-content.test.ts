import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasRepoFile, readJson, REPO_ROOT } from '../helpers/temp.js';

// update / uninstall BR11–BR13 / AC12: repo content checks.
const read = async (rel: string): Promise<string> => (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');
const REPO = 'github.com/toanho1104/maestrokit';

interface Pkg {
  repository?: string | { type?: string; url?: string };
  bugs?: string | { url?: string };
  homepage?: string;
}

describe('package.json links (BR11, AC12)', () => {
  it('AC12: repository, bugs and homepage point at github.com/toanho1104/maestrokit', async () => {
    const p = await readJson<Pkg>(path.join(REPO_ROOT, 'package.json'));
    const repo = typeof p.repository === 'string' ? p.repository : p.repository?.url;
    const bugs = typeof p.bugs === 'string' ? p.bugs : p.bugs?.url;
    expect(repo).toContain(`${REPO}.git`);
    expect(bugs).toContain(`${REPO}/issues`);
    expect(p.homepage).toContain(REPO);
    expect(JSON.stringify(p)).not.toContain('toanho1104/agent');
  });
});

describe('README install / update / remove (BR12, AC12)', () => {
  it('AC12: install from the beta tag — RN/Expo as a dev dependency, Flutter/Dart globally — then init', async () => {
    const t = await read('README.md');
    expect(t).toContain('npm i -D maestrokit@beta');
    expect(t).toContain('npm i -g maestrokit@beta');
    expect(t).toContain('npx maestrokit init');
    expect(t).toMatch(/Flutter/);
  });

  it('AC12: update section — reinstall the beta, then npx maestrokit update', async () => {
    const t = await read('README.md');
    expect(t).toContain('npx maestrokit update');
    // the update step reinstalls the beta first (BR12)
    expect(t.indexOf('npx maestrokit update')).toBeGreaterThan(t.indexOf('maestrokit@beta'));
  });

  it('AC12: remove section — npx maestrokit uninstall, then uninstall the npm package', async () => {
    const t = await read('README.md');
    expect(t).toContain('npx maestrokit uninstall');
    expect(t).toMatch(/npm (uninstall|rm|remove|un) (-D |-g )?maestrokit/);
  });
});

// Private repo only: skipped in the public copy.
describe.skipIf(!hasRepoFile('.claude/commands/feat.md'))('internal feat.md mirrors the product: read each step skill (BR13, AC12)', () => {
  // Changed by install rules (BR9): "once per flow" → in every new session and after a compaction.
  it('AC12: .claude/commands/feat.md tells the main session to read each step skill per session and after a compaction', async () => {
    const t = await read('.claude/commands/feat.md');
    // Changed for step skills out (BR7): the internal step skill path is `docs/dev/steps/<skill>/SKILL.md`.
    const line = t.split('\n').find((l) => /docs\/dev\/steps\/<[^>]+>\/SKILL\.md/.test(l));
    expect(line, 'no `docs/dev/steps/<skill>/SKILL.md` line').toBeDefined();
    expect(line).toMatch(/\bread/i);
    expect(line).toMatch(/new session/i);
    expect(line).toMatch(/compaction/i);
  });
});
