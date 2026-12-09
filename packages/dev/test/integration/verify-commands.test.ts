import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { runVerify } from '@maestrokit/core/verify.js';
import { createTestIo } from '../helpers/io.js';
import { removeDir, writeText } from '../helpers/temp.js';
import { PASSING_SCRIPTS, pathWith, setupVerifyProject, step, type VerifyProject, type VerifyProjectOptions } from '../helpers/verify-project.js';
import { maestrokit } from '../../src/edition.js';
import { testPackageInfo } from '../helpers/project.js';

// stack-free core — verify takes each step's command from config.yml `commands:` → package.json script →
// legacy stack.yaml → "no command" (BR1, BR2; AC1–AC3).
// Changed for git-required init (BR6, AC7): the legacy stack.yaml step is dropped — config.yml → script → "no command".

const cleanup: string[] = [];
let savedPath: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

const OLD_CONFIG = 'keepSpecs: 0\nlanguage: auto\ntesterModel: inherit\n';
const noCommandNote = (s: string): string => `no command — set commands.${s} in .maestrokit/config.yml`;

// Fake tools for a non-JS project: `<tool> <args…>` appends `<tool> <args…>` to <root>/tools.log and exits 0.
const TOOL_JS = `const fs = require('node:fs');
const path = require('node:path');
const [tool, ...args] = process.argv.slice(2);
fs.appendFileSync(path.join(__dirname, '..', 'tools.log'), [tool, ...args].join(' ') + '\\n');
process.exit(0);
`;
async function addTools(p: VerifyProject, tools: readonly string[]): Promise<void> {
  await writeFile(path.join(p.binDir, 'tool.js'), TOOL_JS);
  for (const t of tools) {
    const unix = path.join(p.binDir, t);
    await writeFile(unix, `#!/bin/sh\nexec node "$(dirname "$0")/tool.js" ${t} "$@"\n`);
    await chmod(unix, 0o755);
    await writeFile(path.join(p.binDir, `${t}.cmd`), `@node "%~dp0tool.js" ${t} %*\r\n`);
  }
}
async function toolCalls(p: VerifyProject): Promise<string[]> {
  try {
    return (await readFile(path.join(p.root, 'tools.log'), 'utf8')).split(/\r?\n/).filter((l) => l !== '');
  } catch {
    return [];
  }
}

async function project(options: VerifyProjectOptions & { config?: string; noManifest?: boolean } = {}): Promise<VerifyProject> {
  const p = await setupVerifyProject(options);
  cleanup.push(p.root);
  process.env.PATH = pathWith(p.binDir);
  if (options.noManifest === true) await rm(path.join(p.dir, 'package.json'));
  if (options.config !== undefined) await writeText(path.join(p.dir, '.maestrokit', 'config.yml'), options.config);
  return p;
}
const verify = (cwd: string) => runVerify({ name: maestrokit.name, cwd, signal: new AbortController().signal });

/** AC1's project: Go, no package.json, lint and test in config.yml. */
async function goProject(extra = ''): Promise<VerifyProject> {
  const p = await project({
    noManifest: true,
    config: `${OLD_CONFIG}commands:\n  lint: "golangci-lint run"\n  test: "go test ./..."\n${extra}`,
  });
  await addTools(p, ['golangci-lint', 'go']);
  return p;
}

describe('verify — commands from config.yml, no package.json (AC1)', () => {
  it('AC1: runs the configured lint and test commands, in order; ok', async () => {
    const p = await goProject();
    const r = await verify(p.dir);
    expect(r.ok).toBe(true);
    expect(r.steps.map((s) => [s.name, s.status, s.command])).toEqual([
      ['typecheck', 'skipped', null],
      ['lint', 'pass', 'golangci-lint run'],
      ['test', 'pass', 'go test ./...'],
    ]);
    expect(await toolCalls(p)).toEqual(['golangci-lint run', 'go test ./...']);
  });

  it('AC1: typecheck without a command is skipped with the "no command" note', async () => {
    const p = await goProject();
    const r = await verify(p.dir);
    expect(r.steps[0]).toMatchObject({ name: 'typecheck', status: 'skipped', note: noCommandNote('typecheck') });
  });

  it('AC1: verify prints "– typecheck: no command — set commands.typecheck in .maestrokit/config.yml"; exit 0', async () => {
    const p = await goProject();
    const t = createTestIo(p.dir);
    const code = await verifyCommand({ pkg: await testPackageInfo(), cwd: p.dir, io: t.io, signal: new AbortController().signal, json: false });
    expect(code).toBe(0);
    const out = t.stdout().replace(/\r\n/g, '\n').split('\n').filter((l) => l !== '');
    expect(out).toEqual([`– typecheck: ${noCommandNote('typecheck')}`, '✔ lint', '✔ test']);
  });

  it('AC1: a { skip: <reason> } step is not run and carries the reason', async () => {
    const p = await goProject('  typecheck:\n    skip: covered by lint\n');
    const r = await verify(p.dir);
    expect(r.steps[0]).toMatchObject({ name: 'typecheck', status: 'skipped', command: null, note: 'covered by lint' });
    expect(await toolCalls(p)).toEqual(['golangci-lint run', 'go test ./...']);
  });

  it('AC1: no config.yml, no package.json, no stack.yaml → every step "no command"; ok', async () => {
    const p = await project({ noManifest: true });
    const r = await verify(p.dir);
    expect(r.ok).toBe(true);
    expect(r.steps.map((s) => [s.name, s.status, s.note])).toEqual([
      ['typecheck', 'skipped', noCommandNote('typecheck')],
      ['lint', 'skipped', noCommandNote('lint')],
      ['test', 'skipped', noCommandNote('test')],
    ]);
  });
});

describe('verify — config.yml wins over package.json (AC2)', () => {
  it('AC2: commands.test runs instead of the package.json test script', async () => {
    const p = await project({
      scripts: { ...PASSING_SCRIPTS, test: step('pkgtest') },
      config: `${OLD_CONFIG}commands:\n  test: "${step('cfgtest')}"\n`,
    });
    const r = await verify(p.dir);
    expect(r.steps.find((s) => s.name === 'test')).toMatchObject({ status: 'pass', command: step('cfgtest') });
    expect(await p.steps()).toEqual(['typecheck CI=true', 'lint CI=true', 'cfgtest CI=true']);
  });

  it('AC2: steps without a config command still run their package.json script through the manager', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS, config: `${OLD_CONFIG}commands:\n  test: "${step('cfgtest')}"\n` });
    const r = await verify(p.dir);
    expect(r.steps.map((s) => s.command)).toEqual(['npm run typecheck', 'npm run lint', step('cfgtest')]);
    expect((await p.managerCalls()).map((c) => c.split(' ')[0])).toEqual(['npm', 'npm']);
  });

  it('AC2: a config { skip } beats a package.json script', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS, config: `${OLD_CONFIG}commands:\n  lint:\n    skip: no linter\n` });
    const r = await verify(p.dir);
    expect(r.steps.find((s) => s.name === 'lint')).toMatchObject({ status: 'skipped', command: null, note: 'no linter' });
    expect(await p.steps()).toEqual(['typecheck CI=true', 'test CI=true']);
  });
});

// Changed for git-required init (BR6, AC7): a leftover `.maestrokit/stack.yaml` is no longer read by verify.
describe('verify — a leftover stack.yaml is ignored (AC3; git-required init AC7)', () => {
  const legacy = { typecheck: step('typecheck'), lint: step('lint'), test_all: step('test') };

  it('AC7: stack.yaml commands + config.yml without commands: → every step "no command", nothing run', async () => {
    const p = await project({ stackCommands: legacy, config: OLD_CONFIG });
    const r = await verify(p.dir);
    expect(r.ok).toBe(true);
    expect(r.steps.map((s) => [s.name, s.status, s.note])).toEqual([
      ['typecheck', 'skipped', noCommandNote('typecheck')],
      ['lint', 'skipped', noCommandNote('lint')],
      ['test', 'skipped', noCommandNote('test')],
    ]);
    expect(await p.steps()).toEqual([]);
  });

  it('AC7: stack.yaml `typecheck_covered_by: lint` no longer skips typecheck as "covered by lint"', async () => {
    const p = await project({ stackCommands: { lint: step('lint'), typecheck_covered_by: 'lint', test_all: step('test') }, config: OLD_CONFIG });
    const r = await verify(p.dir);
    expect(r.steps[0]).toMatchObject({ name: 'typecheck', status: 'skipped', note: noCommandNote('typecheck') });
  });

  it('AC3: a package.json script runs; the stack.yaml commands do not', async () => {
    const p = await project({ scripts: { test: step('pkgtest') }, stackCommands: legacy, config: OLD_CONFIG });
    const r = await verify(p.dir);
    expect(r.steps.find((s) => s.name === 'test')?.command).toBe('npm run test');
    expect(await p.steps()).toEqual(['pkgtest CI=true']);
  });
});
