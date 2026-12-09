import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FLUTTER_APP_PUBSPEC, MAIN_DART } from './pubspec.js';
import { makeTempDir, REPO_ROOT } from './temp.js';

/**
 * Temp Flutter apps for `verify` (Flutter verify). No src/ imports.
 *
 * Layout: `<root>/project` (pubspec.yaml, lib/main.dart, `.maestrokit/config.yml` with `FLUTTER_CONFIG` commands, no package.json),
 * `<root>/bin` (a fake `flutter` for sh and cmd.exe — put it first on PATH), `<root>/out` (what the fake prints).
 * `flutter <sub> …` appends `<sub> <args…>` to `<root>/flutter.log`, prints `out/<sub>.txt` and exits with `out/<sub>.code`
 * (default: 1 when it printed something, else 0). No output file → a passing run of that subcommand.
 */
const FLUTTER_JS = `const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const sub = args[0] || '';
fs.appendFileSync(path.join(root, 'flutter.log'), args.join(' ') + '\\n');
const out = path.join(root, 'out', sub + '.txt');
const codeFile = path.join(root, 'out', sub + '.code');
const text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : (sub === 'analyze' ? 'Analyzing project...\\nNo issues found! (ran in 1.2s)\\n' : '00:01 +1: All tests passed!\\n');
process.stdout.write(text);
const code = fs.existsSync(codeFile) ? Number(fs.readFileSync(codeFile, 'utf8').trim()) : fs.existsSync(out) && text.trim() !== '' ? 1 : 0;
process.exit(code);
`;

/**
 * config.yml with the Flutter commands (what the old Flutter profile seeded: lint `flutter analyze`, typecheck covered by lint,
 * test `flutter test`). Changed for git-required init (BR6): verify has no stack.yaml step; the commands come from config.yml.
 */
export const FLUTTER_CONFIG = [
  'keepSpecs: 0',
  'language: auto',
  'commands:',
  '  lint: flutter analyze',
  '  typecheck: { skip: covered by lint }',
  '  test: flutter test',
  '',
].join('\n');

export interface FlutterProject {
  readonly root: string;
  readonly dir: string;
  readonly binDir: string;
  /** `flutter` calls in order, e.g. `analyze`, `test` */
  calls(): Promise<string[]>;
  /** sets what `flutter <sub>` prints (and its exit code); undefined text = passing run */
  output(sub: 'analyze' | 'test', text: string | undefined, code?: number): Promise<void>;
}

/** Recorded output from fixtures/verify-output; `<CWD>/x/y` → absolute native path under `cwd`. */
export async function recorded(name: string, cwd: string): Promise<string> {
  const text = await readFile(path.join(REPO_ROOT, 'fixtures', 'verify-output', name), 'utf8');
  return text.replace(/<CWD>\/(\S+)/g, (_m, rel: string) => path.join(cwd, ...rel.split('/')));
}

export async function setupFlutterProject(options: { pubspec?: string } = {}): Promise<FlutterProject> {
  const root = await makeTempDir('mk-flutter-verify-');
  const dir = path.join(root, 'project');
  const binDir = path.join(root, 'bin');
  const outDir = path.join(root, 'out');
  for (const d of [path.join(dir, '.maestrokit'), path.join(dir, 'lib'), binDir, outDir]) await mkdir(d, { recursive: true });
  await writeFile(path.join(dir, 'pubspec.yaml'), options.pubspec ?? FLUTTER_APP_PUBSPEC);
  await writeFile(path.join(dir, 'lib', 'main.dart'), MAIN_DART);
  await writeFile(path.join(dir, '.maestrokit', 'config.yml'), FLUTTER_CONFIG);

  await writeFile(path.join(binDir, 'flutter.js'), FLUTTER_JS);
  const unix = path.join(binDir, 'flutter');
  await writeFile(unix, '#!/bin/sh\nexec node "$(dirname "$0")/flutter.js" "$@"\n');
  await chmod(unix, 0o755);
  await writeFile(path.join(binDir, 'flutter.cmd'), '@node "%~dp0flutter.js" %*\r\n');

  return {
    root,
    dir,
    binDir,
    async calls() {
      try {
        return (await readFile(path.join(root, 'flutter.log'), 'utf8')).split(/\r?\n/).filter((l) => l !== '');
      } catch {
        return [];
      }
    },
    async output(sub, text, code) {
      const out = path.join(outDir, `${sub}.txt`);
      const codeFile = path.join(outDir, `${sub}.code`);
      await rm(out, { force: true });
      await rm(codeFile, { force: true });
      if (text !== undefined) await writeFile(out, text);
      if (code !== undefined) await writeFile(codeFile, String(code));
    },
  };
}
