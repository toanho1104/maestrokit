import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupProject } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir } from '../helpers/temp.js';
import { codexProject, INIT_CODEX, parseAgentToml, readNorm } from './codex-helpers.js';
import { HAS_VIBE, runVibe, VIBE_ROOT } from './helpers.js';

// init / update install the three assistant reference files for Claude Code and for Codex; the Codex agent TOMLs name the run rules.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const NAMES = ['asking.md', 'layouts.md', 'chain.md'];
const rel = (n: string): string => `.maestrokit/steps/mk-assist/references/${n}`;
const source = (n: string): Promise<string> => readNorm(path.join(VIBE_ROOT, 'shared', 'mk-assist', 'references', n));

async function claude(): Promise<{ dir: string; abs: (r: string) => string; run: (a: string[]) => ReturnType<typeof runVibe> }> {
  const s = await setupProject('bare');
  const home = await makeTempDir('mk-home-');
  cleanup.push(s.root, home);
  const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
  return { dir: s.projectDir, abs: (r) => path.join(s.projectDir, ...r.split('/')), run: (a) => runVibe(a, s.projectDir, env) };
}

describe.skipIf(!HAS_VIBE)('AC14: install lists carry the reference files', () => {
  it('AC14: init for Claude Code installs asking.md, layouts.md and chain.md next to mk-assist, equal to the package files, and lists them in install.json', async () => {
    const p = await claude();
    const r = await p.run(['init', '--learn', 'skip']);
    expect(r.exitCode, r.stderr).toBe(0);
    const record = JSON.parse(await readFile(p.abs('.maestrokit/install.json'), 'utf8')) as { files: { path: string }[] };
    for (const n of NAMES) {
      expect(await exists(p.abs(rel(n))), rel(n)).toBe(true);
      expect(await readNorm(p.abs(rel(n))), n).toBe(await source(n));
      expect(record.files.map((f) => f.path), n).toContain(rel(n));
    }
  });

  it('AC14: update restores a deleted reference file; uninstall removes them all', async () => {
    const p = await claude();
    expect((await p.run(['init', '--learn', 'skip'])).exitCode).toBe(0);
    await rm(p.abs(rel('chain.md')));
    const u = await p.run(['update']);
    expect(u.exitCode, u.stderr).toBe(0);
    expect(await exists(p.abs(rel('chain.md')))).toBe(true);
    const x = await p.run(['uninstall', '--yes']);
    expect(x.exitCode, x.stderr).toBe(0);
    for (const n of NAMES) expect(await exists(p.abs(rel(n))), n).toBe(false);
  });

  it('AC14: init --agent codex installs the same three files, equal to the package files', async () => {
    const p = await codexProject(cleanup);
    const r = await p.run(INIT_CODEX);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const n of NAMES) {
      expect(await exists(p.abs(rel(n))), rel(n)).toBe(true);
      expect(await readNorm(p.abs(rel(n))), n).toBe(await source(n));
    }
  });

  it('AC14: the Codex install keeps the assistant text agent-neutral: AGENTS.md and the installed references name no .claude path', async () => {
    const p = await codexProject(cleanup);
    await p.run(INIT_CODEX);
    expect(await readNorm(p.abs('AGENTS.md'))).not.toContain('.claude/');
    for (const n of NAMES) expect(await readNorm(p.abs(rel(n))), n).not.toContain('.claude/');
  });

  it('AC6: the Codex AGENTS.md block says that until a go only .maestrokit/ is written', async () => {
    const p = await codexProject(cleanup);
    await p.run(INIT_CODEX);
    const t = await readNorm(p.abs('AGENTS.md'));
    expect(t.split('\n').some((l) => /\.maestrokit\//.test(l) && /(only|nothing (else|but))/i.test(l) && /(install|scaffold)/i.test(l))).toBe(true);
  });
});

describe.skipIf(!HAS_VIBE)('AC16: the Codex agent files name the run rules', () => {
  it.each(['mk-developer', 'mk-tester'])('AC16: %s.toml names .maestrokit/steps/mk-rules.md', async (name) => {
    const p = await codexProject(cleanup);
    await p.run(INIT_CODEX);
    const toml = parseAgentToml(await readFile(p.abs(`.codex/agents/${name}.toml`), 'utf8'));
    expect(toml.developer_instructions ?? '').toContain('.maestrokit/steps/mk-rules.md');
  });
});
