import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupProject } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir } from '../helpers/temp.js';
import { codexProject, INIT_CODEX, readNorm } from './codex-helpers.js';
import { HAS_VIBE, runVibe, VIBE_ROOT } from './helpers.js';

// AC11: `foundation.md` is installed by init (Claude Code and Codex) and restored by update; the Codex AGENTS.md block holds the new assistant rule.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const REL = '.maestrokit/steps/mk-new-app/references/foundation.md';
const SOURCE = path.join(VIBE_ROOT, 'shared', 'mk-new-app', 'references', 'foundation.md');

async function claude(): Promise<{ abs: (r: string) => string; run: (a: string[]) => ReturnType<typeof runVibe> }> {
  const s = await setupProject('bare');
  const home = await makeTempDir('mk-home-');
  cleanup.push(s.root, home);
  const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
  return { abs: (r) => path.join(s.projectDir, ...r.split('/')), run: (a) => runVibe(a, s.projectDir, env) };
}

describe.skipIf(!HAS_VIBE)('AC11: foundation.md is installed and restored', () => {
  it('AC11: the package has the source file shared/mk-new-app/references/foundation.md', () => {
    expect(existsSync(SOURCE)).toBe(true);
  });

  it('AC11: init for Claude Code installs it, equal to the package file, and lists it in install.json', async () => {
    const p = await claude();
    const r = await p.run(['init', '--learn', 'skip']);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(p.abs(REL)), REL).toBe(true);
    expect(await readNorm(p.abs(REL))).toBe(await readNorm(SOURCE));
    const record = JSON.parse(await readFile(p.abs('.maestrokit/install.json'), 'utf8')) as { files: { path: string }[] };
    expect(record.files.map((f) => f.path)).toContain(REL);
  });

  it('AC11: init --agent codex installs it, equal to the package file', async () => {
    const p = await codexProject(cleanup);
    const r = await p.run(INIT_CODEX);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(p.abs(REL)), REL).toBe(true);
    expect(await readNorm(p.abs(REL))).toBe(await readNorm(SOURCE));
  });

  it('AC11: update restores a deleted foundation.md (Claude Code); uninstall removes it', async () => {
    const p = await claude();
    expect((await p.run(['init', '--learn', 'skip'])).exitCode).toBe(0);
    await rm(p.abs(REL), { force: true });
    const u = await p.run(['update']);
    expect(u.exitCode, u.stderr).toBe(0);
    expect(await exists(p.abs(REL))).toBe(true);
    const x = await p.run(['uninstall', '--yes']);
    expect(x.exitCode, x.stderr).toBe(0);
    expect(await exists(p.abs(REL))).toBe(false);
  });

  it('AC11: update restores a deleted foundation.md on Codex', async () => {
    const p = await codexProject(cleanup);
    expect((await p.run(INIT_CODEX)).exitCode).toBe(0);
    await rm(p.abs(REL), { force: true });
    const u = await p.run(['update']);
    expect(u.exitCode, u.stderr).toBe(0);
    expect(await exists(p.abs(REL))).toBe(true);
  });
});

describe.skipIf(!HAS_VIBE)('AC3: the Codex AGENTS.md block holds the new assistant rule', () => {
  it('AC3: the block has the two modes and keeps the main-conversation line and the .maestrokit/-only line (same text as the rule file)', async () => {
    const p = await codexProject(cleanup);
    await p.run(INIT_CODEX);
    const block = await readNorm(p.abs('AGENTS.md'));
    const rule = await readNorm(path.join(VIBE_ROOT, 'rules', 'mk-assistant.md'));
    expect(block).toMatch(/\bdiscussion\b/i);
    expect(block).toMatch(/main conversation/i);
    const only = rule.split('\n').find((l) => /\.maestrokit\//.test(l) && /only/i.test(l) && /go/i.test(l)) as string;
    expect(only, 'the rule has the .maestrokit/-only line').toBeDefined();
    expect(block).toContain(only);
    const mode = rule.split('\n').find((l) => /\bwork\b/i.test(l) && /mk-assist\/SKILL\.md/.test(l)) as string;
    expect(mode, 'the rule has the work-mode line').toBeDefined();
    expect(block).toContain(mode);
  });
});
