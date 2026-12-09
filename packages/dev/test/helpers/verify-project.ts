import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import { makeTempDir, REPO_ROOT, writeText } from './temp.js';

/**
 * Temp projects for `verify` (verify / stale). No src/ imports, so CLI tests can use it too.
 *
 * Every script is `node step.js <name> [exitCode] [lines]`: it appends `<name> CI=<value>` to `steps.log`,
 * prints `<name>-out-01` … `<name>-out-<lines>` and exits with `exitCode`. No npm install, no network.
 */
export const STEP_JS = `const fs = require('node:fs');
const [name, code = '0', lines = '0'] = process.argv.slice(2);
fs.appendFileSync('steps.log', name + ' CI=' + process.env.CI + '\\n');
for (let i = 1; i <= Number(lines); i++) console.log(name + '-out-' + String(i).padStart(2, '0'));
process.exit(Number(code));
`;

export type Manager = 'npm' | 'pnpm' | 'yarn' | 'bun';
export const MANAGERS: readonly Manager[] = ['npm', 'pnpm', 'yarn', 'bun'];
export const LOCKFILES: Readonly<Record<Exclude<Manager, 'npm'>, string>> = {
  pnpm: 'pnpm-lock.yaml',
  yarn: 'yarn.lock',
  bun: 'bun.lockb',
};

export interface VerifyProject {
  /** temp root (remove in afterEach) */
  readonly root: string;
  /** project folder (cwd) */
  readonly dir: string;
  /** folder with fake package-manager shims (prepend to PATH) */
  readonly binDir: string;
  /** lines of `steps.log`: which scripts ran, in order, with CI */
  steps(): Promise<string[]>;
  /** lines of the shim log: `<manager> <args…>` per call */
  managerCalls(): Promise<string[]>;
}

export interface VerifyProjectOptions {
  /** package.json scripts (name → command); a missing key = no such script */
  readonly scripts?: Record<string, string>;
  /** lockfile to write (none = npm) */
  readonly lockfile?: string;
  /** a leftover `.maestrokit/stack.yaml` `commands` (the legacy RN profile is copied, commands replaced); omit = no stack.yaml */
  readonly stackCommands?: Record<string, string>;
  /** raw package.json text (overrides scripts) */
  readonly manifestText?: string;
}

/** `node step.js <name> <code> <lines>` */
export const step = (name: string, code = 0, lines = 0): string => `node step.js ${name} ${code} ${lines}`;

export const PASSING_SCRIPTS: Readonly<Record<string, string>> = {
  typecheck: step('typecheck'),
  lint: step('lint'),
  test: step('test'),
};

// A fake manager: logs its argv, then runs package.json scripts[<name>] (the first argv word that names a script) in a shell.
const SHIM_JS = (log: string): string => `const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const [manager, ...args] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, manager + ' ' + args.join(' ') + '\\n');
const scripts = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts || {};
const name = args.find((a) => Object.prototype.hasOwnProperty.call(scripts, a));
if (!scripts[name]) { console.error('shim: no script ' + name); process.exit(97); }
const r = spawnSync(scripts[name], { shell: true, stdio: 'inherit' });
process.exit(r.status === null ? 98 : r.status);
`;

async function readLines(file: string): Promise<string[]> {
  try {
    return (await readFile(file, 'utf8')).split(/\r?\n/).filter((l) => l !== '');
  } catch {
    return [];
  }
}

export async function setupVerifyProject(options: VerifyProjectOptions = {}): Promise<VerifyProject> {
  const root = await makeTempDir('mk-verify-');
  const dir = path.join(root, 'project');
  const binDir = path.join(root, 'bin');
  const shimLog = path.join(root, 'managers.log');
  await mkdir(dir, { recursive: true });
  await mkdir(binDir, { recursive: true });

  const manifest = options.manifestText ?? `${JSON.stringify({ name: 'verify-fixture', version: '1.0.0', private: true, scripts: options.scripts ?? {} }, null, 2)}\n`;
  await writeFile(path.join(dir, 'package.json'), manifest);
  await writeFile(path.join(dir, 'step.js'), STEP_JS);
  if (options.lockfile) await writeFile(path.join(dir, options.lockfile), '');
  if (options.stackCommands) {
    const profile = parse(await readFile(path.join(REPO_ROOT, 'fixtures', 'legacy', 'react-native-stack.yaml'), 'utf8')) as Record<string, unknown>;
    profile.commands = options.stackCommands;
    await writeText(path.join(dir, '.maestrokit', 'stack.yaml'), stringify(profile));
  }

  await writeFile(path.join(binDir, 'shim.js'), SHIM_JS(shimLog));
  for (const m of MANAGERS) {
    const unix = path.join(binDir, m);
    await writeFile(unix, `#!/bin/sh\nexec node "$(dirname "$0")/shim.js" ${m} "$@"\n`);
    await chmod(unix, 0o755);
    await writeFile(path.join(binDir, `${m}.cmd`), `@node "%~dp0shim.js" ${m} %*\r\n`);
  }

  return {
    root,
    dir,
    binDir,
    steps: () => readLines(path.join(dir, 'steps.log')),
    managerCalls: () => readLines(shimLog),
  };
}

/** PATH with `binDir` first. */
export function pathWith(binDir: string): string {
  return `${binDir}${path.delimiter}${process.env.PATH ?? ''}`;
}
