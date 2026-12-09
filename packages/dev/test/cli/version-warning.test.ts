import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupCodeProject } from '../helpers/code-project.js';
import { runCli, type CliResult } from '../helpers/run-cli.js';
import { setupProject } from '../helpers/setup.js';
import { readJson, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';
import { PASSING_SCRIPTS, setupVerifyProject } from '../helpers/verify-project.js';

// The helper commands the flows run (verify, stale, map, where, check-structure) print one warning line on
// stderr when the project was set up with another maestrokit version; output and exit codes stay as they were.
// init, update, uninstall, detect and skills add never print it.

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

const cliVersion = async (): Promise<string> => (await readJson<{ version: string }>(path.join(REPO_ROOT, 'package.json'))).version;

const newerCliLine = (cli: string, rec: string): string =>
  `⚠ maestrokit ${cli} runs here; this project was set up with ${rec} — run npx maestrokit@${cli} update`;
const olderCliLine = (cli: string, rec: string): string =>
  `⚠ maestrokit ${cli} runs here, older than this project (${rec}) — probably a global or cached copy: run npx maestrokit@${rec} …, or update that copy`;
/** Any form of the warning line. */
const WARNING = /maestrokit \S+ runs here/;

const OLDER = '0.0.1';
const NEWER = '99.0.0';

type Helper = 'verify' | 'stale' | 'map' | 'where' | 'check-structure';
const HELPERS: readonly Helper[] = ['verify', 'stale', 'map', 'where', 'check-structure'];
const ARGS: Readonly<Record<Helper, readonly string[]>> = {
  verify: ['verify'],
  stale: ['stale'],
  map: ['map'],
  where: ['where', 'useAuth'],
  'check-structure': ['check-structure', 'src/lib/api.ts'],
};

/** A fresh project the helper can run in: passing scripts for verify, fixtures/code/ for the others. */
async function helperProject(helper: Helper): Promise<string> {
  if (helper === 'verify') {
    const p = await setupVerifyProject({ scripts: PASSING_SCRIPTS });
    cleanup.push(p.root);
    return p.dir;
  }
  const p = await setupCodeProject();
  cleanup.push(p.root);
  return p.dir;
}

const recordFile = (dir: string): string => path.join(dir, '.maestrokit', 'install.json');

/** Writes a valid `.maestrokit/install.json` recording `packageVersion`. */
async function writeRecord(dir: string, packageVersion: string): Promise<void> {
  const record = {
    recordVersion: 1,
    packageVersion,
    installedAt: '2026-01-02T03:04:05.000Z',
    stack: null,
    files: [],
    excludeEntries: null,
    agents: ['claude'],
  };
  await writeText(recordFile(dir), `${JSON.stringify(record, null, 2)}\n`);
}

/** Runs the helper in a fresh project whose record says `recorded` (null = no record, string = raw file text via `raw`). */
async function runHelper(helper: Helper, recorded: string | null, extraArgs: readonly string[] = [], raw?: string): Promise<CliResult> {
  const dir = await helperProject(helper);
  if (raw !== undefined) await writeText(recordFile(dir), raw);
  else if (recorded !== null) await writeRecord(dir, recorded);
  const r = await runCli([...ARGS[helper], ...extraArgs], { cwd: dir });
  // Each run has its own temp project; `map` prints absolute paths, so the folder is replaced before comparing.
  return { ...r, stdout: r.stdout.split(dir).join('<project>') };
}

const linesOf = (text: string): string[] => text.replace(/\r\n/g, '\n').split('\n');
const countWarnings = (text: string): number => linesOf(text).filter((l) => WARNING.test(l)).length;

describe('version warning on the helper commands (CLI)', () => {
  it.each(HELPERS)('AC2: %s in a project set up with an older version → the update line once, first on stderr; stdout and exit code unchanged', async (helper) => {
    const cli = await cliVersion();
    const baseline = await runHelper(helper, cli);
    const r = await runHelper(helper, OLDER);
    expect(linesOf(r.stderr)[0]).toBe(newerCliLine(cli, OLDER));
    expect(countWarnings(r.stderr)).toBe(1);
    expect(r.stdout).toBe(baseline.stdout);
    expect(r.exitCode).toBe(baseline.exitCode);
  });

  it.each(['verify', 'where'] as const)('AC3: %s in a project set up with a newer version → the "older than this project" line', async (helper) => {
    const cli = await cliVersion();
    const r = await runHelper(helper, NEWER);
    expect(linesOf(r.stderr)[0]).toBe(olderCliLine(cli, NEWER));
    expect(countWarnings(r.stderr)).toBe(1);
  });

  it('AC4: same version → no warning line, exit code as without a record', async () => {
    const cli = await cliVersion();
    const noRecord = await runHelper('where', null);
    const r = await runHelper('where', cli);
    expect(r.stderr).not.toMatch(WARNING);
    expect(r.exitCode).toBe(noRecord.exitCode);
  });

  it('AC4: an invalid install.json → no warning line, exit code as without a record', async () => {
    const noRecord = await runHelper('where', null);
    const r = await runHelper('where', null, [], '{ not json');
    expect(r.stderr).not.toMatch(WARNING);
    expect(r.exitCode).toBe(noRecord.exitCode);
  });

  it.each(HELPERS)('AC5: %s --json with an older record → stdout is still exactly one JSON object, the line goes to stderr', async (helper) => {
    const cli = await cliVersion();
    const r = await runHelper(helper, OLDER, ['--json']);
    const out = r.stdout.trim();
    expect(out.split('\n')).toHaveLength(1);
    const data: unknown = JSON.parse(out);
    expect(typeof data === 'object' && data !== null && !Array.isArray(data)).toBe(true);
    expect(r.stdout).not.toMatch(WARNING);
    expect(linesOf(r.stderr)[0]).toBe(newerCliLine(cli, OLDER));
  });
});

describe('no version warning on init, update, uninstall, detect, skills add (CLI)', () => {
  /** A git project installed by this CLI, then its record moved back to an older version. */
  async function installedAtOlderVersion(): Promise<string> {
    const p = await setupProject('bare');
    cleanup.push(p.root);
    const init = await runCli(['init', '--agent', 'claude', '--learn', 'skip'], { cwd: p.projectDir });
    expect(init.exitCode, init.stderr).toBe(0);
    const file = recordFile(p.projectDir);
    const record = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    record.packageVersion = OLDER;
    await writeFile(file, `${JSON.stringify(record, null, 2)}\n`);
    return p.projectDir;
  }

  it.each([
    ['init', ['init', '--agent', 'claude', '--learn', 'skip']],
    ['update', ['update']],
    ['uninstall', ['uninstall', '--yes']],
    ['detect', ['detect']],
    ['skills add', ['skills', 'add', 'rn-core']],
  ] as const)('AC6: %s prints no version warning', async (_name, args) => {
    const dir = await installedAtOlderVersion();
    const r = await runCli(args, { cwd: dir });
    expect(r.stdout).not.toMatch(WARNING);
    expect(r.stderr).not.toMatch(WARNING);
  });
});
