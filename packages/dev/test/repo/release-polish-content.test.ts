import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readJson, REPO_ROOT } from '../helpers/temp.js';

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
  // Changed for npx-only install: every stack installs with `npx maestrokit@beta init`, no dev dependency or global install step.
  it('AC12: install from the beta tag with npx for every stack, then init', async () => {
    const t = await read('README.md');
    expect(t).toContain('npx maestrokit@beta init');
    expect(t).toMatch(/Flutter/);
  });

  // Changed for npx-only install: update runs the beta through npx instead of reinstalling it first.
  it('AC12: update section — npx maestrokit@beta update', async () => {
    const t = await read('README.md');
    expect(t).toContain('npx maestrokit@beta update');
  });

  it('AC12: remove section — npx maestrokit uninstall, then uninstall the npm package', async () => {
    const t = await read('README.md');
    expect(t).toContain('npx maestrokit uninstall');
    expect(t).toMatch(/npm (uninstall|rm|remove|un) (-D |-g )?maestrokit/);
  });
});

// Vibe flow: the internal feat.md mirror (BR13) was retired; nothing internal is checked here any more.
