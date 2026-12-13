import type * as Clack from '@clack/prompts';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_FLAG_ERROR, checkAgents, parseAgentFlag } from '@maestrokit/core/agents.js';
import { detectCommand } from '@maestrokit/core/commands/detect.js';
import { chooseAgents, runInit } from '@maestrokit/core/commands/init.js';
import { runSkillsAdd } from '@maestrokit/core/commands/skills.js';
import { runUninstall } from '@maestrokit/core/commands/uninstall.js';
import { runUpdate } from '@maestrokit/core/commands/update.js';
import type { Edition } from '@maestrokit/core/edition.js';
import { nodeVersionError } from '@maestrokit/core/node-guard.js';
import { loadPackageInfo, type PackageInfo } from '@maestrokit/core/package.js';
import { versionMismatchLine } from '@maestrokit/core/version-check.js';
import { gitExcludePath } from '../helpers/git.js';
import { createTestIo, type TestIo } from '../helpers/io.js';
import { FIXED_NOW, setupProject, type ProjectSetup } from '../helpers/project.js';
import { packagePath, repoPath } from '../helpers/repo-root.js';
import { makeTempDir, readJson, removeDir, writeText, type FixtureName } from '../helpers/temp.js';

// The engine takes the edition (AC1–AC7): a test edition `mk-sample` is driven through the command functions on
// temp git repos; its output must never say `maestrokit`, `/mk-feat` or `/mk-learn-*` (the markers in users' files
// excepted, AC6). Assumed signatures for the new parameters (the edition rides on `pkg.edition`; low-level helpers take
// `name` / `edition` as their last argument): see test-report.md §Assumptions.
// @clack/prompts is mocked for the agent picker only: a real TTY prompt cannot be driven from a test (TV-04).

const prompts = vi.hoisted(() => ({ multiselect: vi.fn() }));
vi.mock('@clack/prompts', async (importOriginal) => {
  const real = await importOriginal<typeof Clack>();
  return { ...real, multiselect: prompts.multiselect };
});

const MAESTROKIT: Edition = { name: 'maestrokit', startCommand: 'mk-feat', learnCommand: 'mk-learn', agents: ['claude', 'codex', 'antigravity', 'cursor'], flowTools: false, flows: { tester: ['mk-feat', 'mk-fix'], rules: ['mk-feat-fast', 'mk-fix-fast'] } };
const SAMPLE: Edition = { name: 'mk-sample', startCommand: 'mk-go', learnCommand: 'mk-study', agents: ['claude'], flowTools: false };
/** The test edition with every agent, for the cases that install Codex, Antigravity or Cursor. */
const SAMPLE_ALL: Edition = { ...SAMPLE, agents: ['claude', 'codex', 'antigravity', 'cursor'] };

const cleanup: string[] = [];
afterEach(async () => {
  prompts.multiselect.mockReset();
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});

async function project(fixture: FixtureName = 'bare', files?: Record<string, string>): Promise<ProjectSetup> {
  const s = await setupProject(fixture, files === undefined ? {} : { files });
  cleanup.push(s.root);
  return s;
}

/** The package of this repo with an edition on it (the real `loadPackageInfo` gives the same shape). */
async function pkgFor(edition: Edition, version?: string): Promise<PackageInfo> {
  const base = await loadPackageInfo(import.meta.url, MAESTROKIT);
  return { ...base, ...(version === undefined ? {} : { version }), edition };
}

const signal = (): AbortSignal => new AbortController().signal;

async function init(
  s: ProjectSetup,
  edition: Edition,
  o: { agents?: Edition['agents']; learn?: 'deep' | 'shallow' | 'skip'; version?: string } = {},
): Promise<TestIo> {
  const out = createTestIo(s.projectDir);
  await runInit({
    cwd: s.projectDir,
    io: out.io,
    signal: signal(),
    pkg: await pkgFor(edition, o.version),
    now: () => FIXED_NOW,
    agents: o.agents ?? ['claude'],
    learn: o.learn ?? 'skip',
  });
  return out;
}

async function update(s: ProjectSetup, edition: Edition, o: { agents?: Edition['agents']; version?: string; force?: boolean } = {}): Promise<TestIo> {
  const out = createTestIo(s.projectDir);
  await runUpdate({
    cwd: s.projectDir,
    io: out.io,
    signal: signal(),
    pkg: await pkgFor(edition, o.version),
    force: o.force ?? false,
    ...(o.agents === undefined ? {} : { agents: o.agents }),
  });
  return out;
}

async function rejection(run: () => Promise<unknown>): Promise<MaestroError> {
  try {
    await run();
  } catch (error) {
    return error as MaestroError;
  }
  throw new Error('expected a rejection, but the call resolved');
}
interface MaestroError extends Error {
  readonly code: string;
  readonly hint?: string;
}
const said = (e: MaestroError): string => `${e.message}\n${e.hint ?? ''}`;

/** Edition words left in a text once the `.maestrokit/` folder name is taken out (it is a marker, AC6). */
function leaks(text: string): string[] {
  return text.replace(/\.maestrokit\b/g, '').match(/maestrokit|mk-feat|mk-learn/g) ?? [];
}

const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const read = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');

describe('edition — the descriptor and the package (AC1, AC2)', () => {
  it('AC1: packages/dev/src/edition.ts exports `maestrokit` with its name, commands and four agents', async () => {
    const file = pathToFileURL(packagePath('src/edition.ts')).href;
    const mod = (await import(/* @vite-ignore */ file)) as { maestrokit?: Edition };
    expect(mod.maestrokit).toEqual(MAESTROKIT);
  });

  it('AC1: packages/core/src/edition.ts declares `interface Edition` with name, startCommand, learnCommand, agents', () => {
    const file = repoPath('packages/core/src/edition.ts');
    expect(existsSync(file)).toBe(true);
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    expect(text).toMatch(/export interface Edition\b/);
    for (const field of ['name', 'startCommand', 'learnCommand', 'agents']) expect(text, field).toMatch(new RegExp(`\\b${field}\\b\\s*:`));
  });

  it('AC1: the engine does not hold an edition value — `maestrokit` is declared only in packages/dev', () => {
    const file = repoPath('packages/core/src/edition.ts');
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    expect(text).not.toMatch(/startCommand\s*:\s*['"]/);
    expect(existsSync(packagePath('src/edition.ts'))).toBe(true);
  });

  it('AC2: finds the package named after the edition and returns it with the edition', async () => {
    const root = await makeTempDir('mk-pkg-');
    cleanup.push(root);
    await writeText(path.join(root, 'package.json'), JSON.stringify({ name: 'mk-sample', version: '3.2.1', bugs: 'https://example.test/bugs' }));
    const info = await loadPackageInfo(pathToFileURL(path.join(root, 'dist', 'cli.js')), SAMPLE);
    expect(info).toMatchObject({ root, version: '3.2.1', bugsUrl: 'https://example.test/bugs', edition: SAMPLE });
  });

  it('AC2: skips a package.json of another name on the way up (a maestrokit package is not an mk-sample package)', async () => {
    const root = await makeTempDir('mk-pkg-');
    cleanup.push(root);
    await writeText(path.join(root, 'package.json'), JSON.stringify({ name: 'mk-sample', version: '1.0.0', bugs: 'https://example.test/b' }));
    await writeText(path.join(root, 'node_modules', 'maestrokit', 'package.json'), JSON.stringify({ name: 'maestrokit', version: '9.9.9', bugs: 'https://example.test/m' }));
    const info = await loadPackageInfo(pathToFileURL(path.join(root, 'node_modules', 'maestrokit', 'dist', 'x.js')), SAMPLE);
    expect(info.root).toBe(root);
    expect(info.version).toBe('1.0.0');
  });

  it('AC2: no package of that name → an error that names the edition, not maestrokit', async () => {
    const root = await makeTempDir('mk-pkg-');
    cleanup.push(root);
    await writeText(path.join(root, 'package.json'), JSON.stringify({ name: 'maestrokit', version: '1.0.0', bugs: 'https://example.test/m' }));
    const error = await rejection(() => loadPackageInfo(pathToFileURL(path.join(root, 'dist', 'x.js')), SAMPLE));
    expect(error.code).toBe('PACKAGE_CONTENT_INVALID');
    expect(error.message).toContain('mk-sample');
    expect(leaks(error.message)).toEqual([]);
  });

  it('AC2: a damaged mk-sample manifest → an error that names the edition and the file', async () => {
    const root = await makeTempDir('mk-pkg-');
    cleanup.push(root);
    await writeText(path.join(root, 'package.json'), JSON.stringify({ name: 'mk-sample' }));
    const error = await rejection(() => loadPackageInfo(pathToFileURL(path.join(root, 'x.js')), SAMPLE));
    expect(error.code).toBe('PACKAGE_CONTENT_INVALID');
    expect(error.message).toContain('mk-sample');
    expect(leaks(error.message)).toEqual([]);
  });

  it('AC2: the maestrokit edition finds this repo package and keeps it', async () => {
    const info = await loadPackageInfo(pathToFileURL(packagePath('src/main.ts')), MAESTROKIT);
    expect(info.root).toBe(path.dirname(packagePath('package.json')));
    expect(info.edition).toEqual(MAESTROKIT);
  });
});

describe('edition — every user-facing line names the edition (AC3)', () => {
  it('AC3: init (Claude Code, learn skipped) says mk-sample, /mk-go, npx mk-sample detect and /mk-study-shallow', async () => {
    const s = await project();
    const out = await init(s, SAMPLE, { learn: 'skip' });
    const text = out.all();
    expect(text).toContain('mk-sample');
    expect(text).toContain('Done. Type `/mk-go <description>` to start.');
    expect(text).toContain('npx mk-sample detect');
    expect(text).toContain('`/mk-study-shallow`');
    expect(leaks(text)).toEqual([]);
  });

  it('AC3: init (Claude Code + Codex, shallow learn) types /mk-study-shallow and $mk-study-shallow; the code map `where` hint names mk-sample', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 220; i++) files[`src/f${String(i).padStart(3, '0')}.ts`] = `export const a${String(i)} = ${String(i)};\n`;
    const s = await project('bare', files);
    const out = await init(s, SAMPLE_ALL, { agents: ['claude', 'codex'], learn: 'shallow' });
    const text = out.all();
    expect(text).toContain('Done. Type `$mk-go <description>` to start.');
    expect(text).toContain('Next: type `/mk-study-shallow`');
    expect(text).toContain('Next: type `$mk-study-shallow`');
    expect(leaks(text)).toEqual([]);
    const mapDir = abs(s.projectDir, '.maestrokit/knowledge/code-map');
    const mds = await Promise.all((await readdir(mapDir)).filter((f) => f.endsWith('.md')).map((f) => readFile(path.join(mapDir, f), 'utf8')));
    const cut = mds.find((md) => md.includes('more files'));
    expect(cut, 'a folder map was cut').toBeDefined();
    expect(cut).toContain('run mk-sample where <name>');
  });

  it('AC3: init errors — already installed and not a git repo — name mk-sample in message and hint', async () => {
    const s = await project();
    await init(s, SAMPLE);
    const again = await rejection(() => init(s, SAMPLE));
    expect(again.code).toBe('ALREADY_INSTALLED');
    expect(said(again)).toContain('mk-sample is already installed here');
    expect(said(again)).toContain('mk-sample update --agent');
    expect(leaks(said(again))).toEqual([]);
    const bare = await setupProject('bare', { git: false });
    cleanup.push(bare.root);
    const noGit = await rejection(() => init(bare, SAMPLE));
    expect(noGit.code).toBe('NOT_A_GIT_REPO');
    expect(said(noGit)).toContain('mk-sample needs a git repository');
    expect(leaks(said(noGit))).toEqual([]);
  });

  it('AC3: update — up to date, the summary of an agent change, and the older-CLI error and hint — names mk-sample', async () => {
    const s = await project();
    await init(s, SAMPLE_ALL, { version: '1.0.0' });
    const same = await update(s, SAMPLE_ALL, { version: '1.0.0' });
    expect(same.stdout()).toContain('Already up to date (mk-sample 1.0.0).');
    const changed = await update(s, SAMPLE_ALL, { version: '1.0.0', agents: ['claude', 'cursor'] });
    expect(changed.stdout()).toContain('mk-sample 1.0.0 → 1.0.0 updated');
    expect(leaks(`${same.all()}\n${changed.all()}`)).toEqual([]);
    const older = await rejection(() => update(s, SAMPLE_ALL, { version: '0.0.1' }));
    expect(older.code).toBe('OLDER_CLI');
    expect(said(older)).toContain('set up with mk-sample 1.0.0');
    expect(said(older)).toContain('npx mk-sample@1.0.0 update');
    expect(leaks(said(older))).toEqual([]);
  });

  it('AC3: uninstall — the confirmation hint, the "removed" line, and NOT_INSTALLED — name mk-sample', async () => {
    const s = await project();
    const notInstalled = await rejection(async () => {
      const out = createTestIo(s.projectDir);
      await runUninstall({ cwd: s.projectDir, io: out.io, signal: signal(), yes: true, pkg: await pkgFor(SAMPLE) });
    });
    expect(notInstalled.code).toBe('NOT_INSTALLED');
    expect(said(notInstalled)).toContain('mk-sample is not installed here');
    expect(said(notInstalled)).toContain('mk-sample init');
    await init(s, SAMPLE);
    const refused = await rejection(async () => {
      const out = createTestIo(s.projectDir);
      await runUninstall({ cwd: s.projectDir, io: out.io, signal: signal(), yes: false, pkg: await pkgFor(SAMPLE) });
    });
    expect(said(refused)).toContain('mk-sample uninstall --yes');
    const out = createTestIo(s.projectDir);
    await runUninstall({ cwd: s.projectDir, io: out.io, signal: signal(), yes: true, pkg: await pkgFor(SAMPLE) });
    expect(out.stdout()).toContain('mk-sample removed');
    expect(leaks(`${said(notInstalled)}\n${said(refused)}\n${out.all()}`)).toEqual([]);
  });

  it('AC3: skills add (usage, version mismatch) and detect (install hint, uncovered-language line) name mk-sample', async () => {
    const python: Record<string, string> = {};
    for (let i = 0; i < 30; i++) python[`tools/t${String(i)}.py`] = `print(${String(i)})\n`.repeat(20); // Python is most of the code: the uncovered-language line shows
    const s = await project('bare', python);
    await init(s, SAMPLE, { version: '1.0.0' });
    const usage = createTestIo(s.projectDir);
    const code = await runSkillsAdd({ cwd: s.projectDir, io: usage.io, signal: signal(), pkg: await pkgFor(SAMPLE, '1.0.0'), names: [], suggested: false });
    expect(code).toBe(2);
    expect(usage.stderr()).toContain('mk-sample skills add rn-core');
    const mismatch = await rejection(async () => {
      const out = createTestIo(s.projectDir);
      await runSkillsAdd({ cwd: s.projectDir, io: out.io, signal: signal(), pkg: await pkgFor(SAMPLE, '2.0.0'), names: ['rn-core'], suggested: false });
    });
    expect(said(mismatch)).toContain('This project has mk-sample 1.0.0');
    expect(said(mismatch)).toContain('mk-sample update');
    const detect = createTestIo(s.projectDir);
    const pkg = await pkgFor(SAMPLE);
    await detectCommand({ cwd: s.projectDir, io: detect.io, json: false, contentRoot: pkg.root, pkg });
    expect(detect.stdout()).toContain('npx mk-sample skills add --suggested');
    expect(detect.stdout()).toContain('No mk-sample skill for');
    expect(leaks(`${usage.all()}\n${said(mismatch)}\n${detect.all()}`)).toEqual([]);
  });

  it('AC3: the Node guard line and the version-mismatch warning name the edition (name is the last argument)', async () => {
    expect(nodeVersionError('18.0.0', 'mk-sample')).toBe('mk-sample needs Node.js 22.12 or newer (found v18.0.0)');
    expect(nodeVersionError('22.12.0', 'mk-sample')).toBeNull();
    const s = await project();
    await init(s, SAMPLE, { version: '2.0.0' });
    const older = await versionMismatchLine(s.projectDir, '1.0.0', 'mk-sample');
    expect(older).toContain('mk-sample 1.0.0 runs here');
    expect(older).toContain('npx mk-sample@2.0.0');
    const newer = await versionMismatchLine(s.projectDir, '3.0.0', 'mk-sample');
    expect(newer).toContain('npx mk-sample@3.0.0 update');
    expect(leaks(`${older}\n${newer}`)).toEqual([]);
  });
});

describe('edition — allow rules use the edition (AC4)', () => {
  it('AC4: init writes Bash(npx mk-sample:*) to .claude/settings.local.json, not npx maestrokit; the record agrees', async () => {
    const s = await project();
    const out = await init(s, SAMPLE);
    const settings = await readJson<{ permissions: { allow: string[] } }>(abs(s.projectDir, '.claude/settings.local.json'));
    expect(settings.permissions.allow).toContain('Bash(npx mk-sample:*)');
    expect(settings.permissions.allow).not.toContain('Bash(npx maestrokit:*)');
    const record = await readJson<{ settings?: { added: string[] } }>(abs(s.projectDir, '.maestrokit/install.json'));
    expect(record.settings?.added).toContain('Bash(npx mk-sample:*)');
    expect(leaks(out.all())).toEqual([]);
  });

  it('AC4: init for Codex writes the prefix rule for npx mk-sample into .codex/rules/maestrokit.rules', async () => {
    const s = await project();
    await init(s, SAMPLE_ALL, { agents: ['codex'] });
    const rules = await read(s.projectDir, '.codex/rules/maestrokit.rules');
    expect(rules).toContain('prefix_rule(pattern=["npx", "mk-sample"], decision="allow")');
    expect(rules).not.toContain('"maestrokit"]');
    expect(rules).not.toMatch(/pattern=\["npx", "maestrokit"\]/);
  });

  it.each([
    ['antigravity', 'Done. Type `/mk-go <description>` in Antigravity to start.', 'Antigravity asks before each command'],
    ['cursor', 'Done. Type `/mk-go <description>` in Cursor to start.', 'Cursor asks before each command'],
  ] as const)('AC4: init for %s prints the done line and the "allow these commands" line with npx mk-sample', async (agent, done, asks) => {
    const s = await project();
    const out = await init(s, SAMPLE_ALL, { agents: [agent] });
    const text = out.stdout();
    expect(text).toContain(done);
    const line = text.split('\n').find((l) => l.includes(asks));
    expect(line, `the "${asks}" line`).toBeDefined();
    expect(line).toContain('npx mk-sample');
    expect(leaks(text)).toEqual([]);
  });

  it('AC4: update that adds Cursor prints the allow line with npx mk-sample', async () => {
    const s = await project();
    await init(s, SAMPLE_ALL);
    const out = await update(s, SAMPLE_ALL, { agents: ['claude', 'cursor'] });
    const line = out.stdout().split('\n').find((l) => l.includes('Cursor asks before each command'));
    expect(line, 'the Cursor allow line').toBeDefined();
    expect(line).toContain('npx mk-sample');
    expect(line).not.toContain('npx maestrokit');
  });
});

describe('edition — the agents of the edition (AC5)', () => {
  it('AC5: an edition with agents [claude] rejects --agent codex with an error that lists its agents', () => {
    const r = parseAgentFlag('codex', SAMPLE);
    expect('error' in r).toBe(true);
    const message = 'error' in r ? r.error : '';
    expect(message).toContain('claude');
    expect(message).not.toMatch(/antigravity|cursor/);
  });

  it('AC5: --agent claude is accepted; `both` (claude + codex) is not', () => {
    expect(parseAgentFlag('claude', SAMPLE)).toEqual({ agents: ['claude'] });
    expect('error' in parseAgentFlag('both', SAMPLE)).toBe(true);
  });

  it('AC5: checkAgents refuses an agent the edition does not install', () => {
    expect(checkAgents(['claude'], SAMPLE)).toEqual({ agents: ['claude'] });
    expect('error' in checkAgents(['claude', 'codex'], SAMPLE)).toBe(true);
  });

  it('AC5: the picker offers only the agents of the edition', async () => {
    prompts.multiselect.mockResolvedValue(['claude']);
    const s = await project();
    const out = createTestIo(s.projectDir, { stdinTTY: true, stdoutTTY: true });
    expect(await chooseAgents(out.io, SAMPLE)).toEqual(['claude']);
    const arg = prompts.multiselect.mock.calls[0]?.[0] as { message: string; options: { value: string }[] };
    expect(arg.options.map((o) => o.value)).toEqual(['claude']);
    expect(arg.message).toContain('mk-sample');
    expect(arg.message).not.toContain('maestrokit');
  });

  it('AC5: the picker of maestrokit still offers its four agents', async () => {
    prompts.multiselect.mockResolvedValue(['claude']);
    const s = await project();
    const out = createTestIo(s.projectDir, { stdinTTY: true, stdoutTTY: true });
    await chooseAgents(out.io, MAESTROKIT);
    const arg = prompts.multiselect.mock.calls[0]?.[0] as { message: string; options: { value: string }[] };
    expect(arg.options.map((o) => o.value)).toEqual(['claude', 'codex', 'antigravity', 'cursor']);
    expect(arg.message).toBe('Install maestrokit for which coding agents?');
  });

  it('AC5: maestrokit keeps today\'s flag text and errors', () => {
    expect(parseAgentFlag('nope', MAESTROKIT)).toEqual({ error: AGENT_FLAG_ERROR });
    expect(AGENT_FLAG_ERROR).toBe('--agent must be claude, codex, antigravity, cursor or both (comma-separated for several)');
    expect(parseAgentFlag('both', MAESTROKIT)).toEqual({ agents: ['claude', 'codex'] });
    expect(parseAgentFlag('codex,antigravity', MAESTROKIT)).toEqual({ error: '--agent cannot combine codex and antigravity yet (both use .agents/skills/)' });
  });
});

describe('edition — markers in users\' files keep maestrokit in every edition (AC6)', () => {
  it('AC6: .git/info/exclude and AGENTS.md carry the maestrokit blocks', async () => {
    const s = await project();
    await init(s, SAMPLE_ALL, { agents: ['claude', 'codex'] });
    const exclude = await readFile(await gitExcludePath(s.projectDir), 'utf8');
    expect(exclude).toContain('# >>> maestrokit (managed by maestrokit init; do not edit)');
    expect(exclude).toContain('# <<< maestrokit');
    expect(exclude).not.toContain('mk-sample');
    const agentsMd = await read(s.projectDir, 'AGENTS.md');
    expect(agentsMd).toContain('<!-- >>> maestrokit -->');
    expect(agentsMd).toContain('<!-- <<< maestrokit -->');
  });

  it('AC6: the .maestrokit/ folder and .codex/rules/maestrokit.rules keep their names', async () => {
    const s = await project();
    await init(s, SAMPLE_ALL, { agents: ['claude', 'codex'] });
    expect(existsSync(abs(s.projectDir, '.maestrokit/install.json'))).toBe(true);
    expect(existsSync(abs(s.projectDir, '.codex/rules/maestrokit.rules'))).toBe(true);
    expect(existsSync(abs(s.projectDir, '.mk-sample'))).toBe(false);
    expect(existsSync(abs(s.projectDir, '.codex/rules/mk-sample.rules'))).toBe(false);
  });

  it('AC6: the code-map header says "generated by maestrokit map"', async () => {
    const s = await project();
    await init(s, SAMPLE, { learn: 'shallow' });
    const mapDir = abs(s.projectDir, '.maestrokit/knowledge/code-map');
    const mds = (await readdir(mapDir)).filter((f) => f.endsWith('.md'));
    expect(mds.length).toBeGreaterThan(0);
    for (const f of mds) expect(await readFile(path.join(mapDir, f), 'utf8'), f).toContain('<!-- generated by maestrokit map; do not edit -->');
  });

  it('AC6: uninstall of the mk-sample edition removes the maestrokit blocks it wrote', async () => {
    const s = await project();
    await init(s, SAMPLE_ALL, { agents: ['claude', 'codex'] });
    const out = createTestIo(s.projectDir);
    await runUninstall({ cwd: s.projectDir, io: out.io, signal: signal(), yes: true, pkg: await pkgFor(SAMPLE_ALL) });
    const exclude = await readFile(await gitExcludePath(s.projectDir), 'utf8');
    expect(exclude).not.toContain('maestrokit');
    expect(existsSync(abs(s.projectDir, '.maestrokit'))).toBe(false);
  });
});

describe('edition — maestrokit stays as it is (AC7)', () => {
  it('AC7: with the maestrokit edition init says maestrokit, /mk-feat, npx maestrokit and /mk-learn-shallow', async () => {
    const s = await project();
    const out = await init(s, MAESTROKIT, { learn: 'skip' });
    const text = out.all();
    expect(text).toContain('Done. Type `/mk-feat <description>` to start.');
    expect(text).toContain('Later: `npx maestrokit detect`');
    expect(text).toContain('`/mk-learn-shallow`');
    const settings = await readJson<{ permissions: { allow: string[] } }>(abs(s.projectDir, '.claude/settings.local.json'));
    expect(settings.permissions.allow).toContain('Bash(npx maestrokit:*)');
  });

  it('AC7: the maestrokit edition errors and the update summary keep today\'s text', async () => {
    const s = await project();
    await init(s, MAESTROKIT, { version: '1.0.0' });
    const again = await rejection(() => init(s, MAESTROKIT));
    expect(again.message).toBe('maestrokit is already installed here');
    expect(again.hint).toBe('Nothing was changed. To change the agents: maestrokit update --agent <agents>.');
    const same = await update(s, MAESTROKIT, { version: '1.0.0' });
    expect(same.stdout()).toBe('Already up to date (maestrokit 1.0.0).\n');
    expect(nodeVersionError('18.0.0', 'maestrokit')).toBe('maestrokit needs Node.js 22.12 or newer (found v18.0.0)');
  });

  it('AC7: packages/core/src holds no edition command wording: no `npx maestrokit`, `mk-feat`, `mk-fix` or `mk-learn` in any engine file', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const child = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(child);
        else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry.name)) files.push(child);
      }
    };
    walk(repoPath('packages/core/src'));
    expect(files.length).toBeGreaterThan(0);
    const hits = files.filter((f) => /npx maestrokit|\bmk-(feat|fix|learn)\b/.test(readFileSync(f, 'utf8'))).map((f) => path.relative(repoPath('.'), f).split(path.sep).join('/'));
    expect(hits).toEqual([]);
  });

  it('AC7: the core-package test no longer exempts commands/init.ts from the "no /mk-feat in core/src" check', () => {
    const text = readFileSync(packagePath('test/repo/core-package.test.ts'), 'utf8');
    expect(text).not.toMatch(/file !== moved/);
    expect(text).not.toMatch(/const moved = `\$\{CORE\}/);
  });

  it('AC7: no engine file builds a user-facing line from a literal `maestrokit ` word (the name comes from the edition)', () => {
    // `.maestrokit/`, `# >>> maestrokit`, `<!-- generated by maestrokit map`, `.maestrokit-staging-` are markers (AC6); strip them first.
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.ts$/.test(e.name) ? [path.join(dir, e.name)] : []));
    const spots: string[] = [];
    for (const file of walk(repoPath('packages/core/src/commands'))) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        const code = line.replace(/\.maestrokit\b/g, '').replace(/MAESTROKIT_DIR/g, '');
        if (/['"`][^'"`]*\bmaestrokit\b[^'"`]*['"`]/.test(code)) spots.push(`${path.basename(file)}:${String(i + 1)}`);
      });
    }
    expect(spots).toEqual([]);
  });
});
