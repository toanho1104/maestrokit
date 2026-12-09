import { chmod, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { runVerify } from '@maestrokit/core/verify.js';
import { createTestIo } from '../helpers/io.js';
import { removeDir, writeText } from '../helpers/temp.js';
import { PASSING_SCRIPTS, pathWith, setupVerifyProject, step, type VerifyProject, type VerifyProjectOptions } from '../helpers/verify-project.js';
import { maestrokit } from '../../src/edition.js';
import { testPackageInfo } from '../helpers/project.js';

// update / uninstall BR10 / AC11: an ESLint-based lint step without an ESLint config is skipped.
// Fake `eslint` and `expo` binaries (first on PATH) append to steps.log, so the test proves whether the command ran.
const cleanup: string[] = [];
let savedPath: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function fakeBin(binDir: string, name: string): Promise<void> {
  const unix = path.join(binDir, name);
  await writeFile(unix, `#!/bin/sh\necho "${name} $*" >> steps.log\n`);
  await chmod(unix, 0o755);
  await writeFile(path.join(binDir, `${name}.cmd`), `@echo ${name} %*>> steps.log\r\n`);
}
async function project(options: VerifyProjectOptions, files: Record<string, string> = {}): Promise<VerifyProject> {
  const p = await setupVerifyProject(options);
  cleanup.push(p.root);
  await fakeBin(p.binDir, 'eslint');
  await fakeBin(p.binDir, 'expo');
  for (const [rel, text] of Object.entries(files)) await writeText(path.join(p.dir, ...rel.split('/')), text);
  process.env.PATH = pathWith(p.binDir);
  return p;
}
const expoManifest = (scripts: Record<string, string>, extra: Record<string, unknown> = {}): string =>
  `${JSON.stringify({ name: 'expo-app', version: '1.0.0', private: true, dependencies: { expo: '~52.0.0', 'react-native': '0.76.0' }, scripts, ...extra }, null, 2)}\n`;
const verify = (cwd: string) => runVerify({ name: maestrokit.name, cwd, signal: new AbortController().signal });
const lintOf = async (cwd: string) => (await verify(cwd)).steps.find((s) => s.name === 'lint');
const ran = async (p: VerifyProject, name: string): Promise<boolean> => (await p.steps()).some((l) => l.startsWith(`${name} `));

describe('verify lint guard — no ESLint config (BR10, AC11)', () => {
  it('AC11: Expo project, lint script "expo lint", no config → lint skipped with the note; expo lint not run', async () => {
    const p = await project({ manifestText: expoManifest({ ...PASSING_SCRIPTS, lint: 'expo lint' }) });
    const r = await verify(p.dir);
    expect(r.steps.find((s) => s.name === 'lint')).toMatchObject({ status: 'skipped', note: 'no ESLint config', exitCode: null });
    expect(await ran(p, 'expo')).toBe(false);
    expect((await p.managerCalls()).some((c) => /\blint\b/.test(c))).toBe(false);
    expect(r.ok).toBe(true);
    expect(await p.steps()).toEqual(['typecheck CI=true', 'test CI=true']);
  });

  it('AC11: lint script "eslint ." without config → skipped, eslint not run', async () => {
    const p = await project({ scripts: { ...PASSING_SCRIPTS, lint: 'eslint .' } });
    expect(await lintOf(p.dir)).toMatchObject({ status: 'skipped', note: 'no ESLint config' });
    expect(await ran(p, 'eslint')).toBe(false);
  });

  // Changed for git-required init (BR6, AC7): a leftover stack.yaml lint is not read — lint has no command at all.
  it('AC11: no lint script, a leftover stack.yaml lint "eslint ." → skipped with "no command", not run', async () => {
    const p = await project({
      scripts: { typecheck: PASSING_SCRIPTS.typecheck!, test: PASSING_SCRIPTS.test! },
      stackCommands: { typecheck: step('typecheck-fb'), test_all: step('test-fb'), lint: 'eslint .' },
    });
    expect(await lintOf(p.dir)).toMatchObject({ status: 'skipped', note: 'no command — set commands.lint in .maestrokit/config.yml' });
    expect(await ran(p, 'eslint')).toBe(false);
  });

  it('AC11: verify text prints "– lint skipped (no ESLint config)"', async () => {
    const p = await project({ manifestText: expoManifest({ ...PASSING_SCRIPTS, lint: 'expo lint' }) });
    const out = createTestIo(p.dir);
    const code = await verifyCommand({ pkg: await testPackageInfo(), cwd: p.dir, io: out.io, signal: new AbortController().signal, json: false });
    expect(code).toBe(0);
    expect(out.stdout().replace(/\r\n/g, '\n').split('\n')).toContain('– lint skipped (no ESLint config)');
  });
});

describe('verify lint guard — with an ESLint config (BR10, AC11)', () => {
  it.each([
    ['eslint.config.js', 'export default [];\n'],
    ['eslint.config.mjs', 'export default [];\n'],
    ['eslint.config.ts', 'export default [];\n'],
    ['.eslintrc', '{}\n'],
    ['.eslintrc.json', '{}\n'],
    ['.eslintrc.js', 'module.exports = {};\n'],
    ['.eslintrc.yml', 'root: true\n'],
  ])('AC11: Expo project with %s → expo lint runs as today', async (file, body) => {
    const p = await project({ manifestText: expoManifest({ ...PASSING_SCRIPTS, lint: 'expo lint' }) }, { [file]: body });
    const lint = await lintOf(p.dir);
    expect(lint).toMatchObject({ status: 'pass', exitCode: 0 });
    expect(lint?.note).toBeUndefined();
    expect(await ran(p, 'expo')).toBe(true);
  });

  it('AC11: package.json#eslintConfig → eslint runs', async () => {
    const p = await project({ manifestText: expoManifest({ ...PASSING_SCRIPTS, lint: 'eslint .' }, { eslintConfig: { root: true } }) });
    expect(await lintOf(p.dir)).toMatchObject({ status: 'pass' });
    expect(await ran(p, 'eslint')).toBe(true);
  });

  it('AC11: a lint script that is not ESLint-based runs without any ESLint config', async () => {
    const p = await project({ scripts: PASSING_SCRIPTS });
    expect(await lintOf(p.dir)).toMatchObject({ status: 'pass', exitCode: 0 });
    expect(await p.steps()).toContain('lint CI=true');
  });
});
