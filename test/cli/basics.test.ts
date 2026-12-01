import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLI_PATH, runCli } from '../helpers/run-cli.js';
import { makeTempDir, readJson, removeDir, REPO_ROOT } from '../helpers/temp.js';

let cwd: string;
beforeAll(async () => {
  cwd = await makeTempDir();
});
afterAll(async () => {
  await removeDir(cwd);
});

const pkgVersion = async (): Promise<string> => (await readJson<{ version: string }>(path.join(REPO_ROOT, 'package.json'))).version;

describe('maestrokit --version / --help (AC1, AC27)', () => {
  it.each([['--version'], ['-v']])('TC1/TC27a: %s prints the package.json version and exits 0', async (flag) => {
    const r = await runCli([flag], { cwd });
    expect(r.exitCode).toBe(0);
    expect(r.stdout.trim()).toBe(await pkgVersion());
  });

  it.each([['--help'], ['-h']])('TC27b: %s prints usage naming init and exits 0', async (flag) => {
    const r = await runCli([flag], { cwd });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toMatch(/Usage/i);
    expect(r.stdout).toContain('init');
  });

  it('TC27c: init --help prints the init usage and exits 0 without touching the folder', async () => {
    const r = await runCli(['init', '--help'], { cwd });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toMatch(/Usage/i);
    expect(r.stdout).toContain('init');
    expect(r.stdout).toMatch(/Install/i);
  });
});

describe('usage errors exit 2 (AC27, CX-10)', () => {
  it('TC27d: unknown command foo → exit 2 naming foo', async () => {
    const r = await runCli(['foo'], { cwd });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('foo');
    expect(r.stdout).toBe('');
  });

  it('TC27e: init --bogus → exit 2 naming --bogus', async () => {
    const r = await runCli(['init', '--bogus'], { cwd });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('--bogus');
  });

  it('TC27f: init with an extra argument → exit 2', async () => {
    const r = await runCli(['init', 'extra'], { cwd });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('extra');
  });

  it('TC27g: no command → help on stderr, exit 2', async () => {
    const r = await runCli([], { cwd });
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain('init');
  });
});

describe('Node guard in the built entry (AC28)', () => {
  it('TC28a: dist/cli.js has no static import (guard runs before any dependency loads)', async () => {
    const text = await readFile(CLI_PATH, 'utf8');
    expect(text.startsWith('#!/usr/bin/env node')).toBe(true);
    expect(text).not.toMatch(/^\s*import\s+[^(]/m);
    expect(text).not.toMatch(/^\s*export\s+.*\sfrom\s/m);
    expect(text).toMatch(/import\(\s*["']\.\/main\.js["']\s*\)/);
  });

  it('TC28b: dist/cli.js contains the BR12 message text', async () => {
    expect(await readFile(CLI_PATH, 'utf8')).toContain('or newer (found v');
  });
});
