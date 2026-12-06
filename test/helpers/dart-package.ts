import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DART_PUBSPEC } from './pubspec.js';
import { makeTempDir } from './temp.js';

/**
 * Temp pure Dart packages for `verify` (Dart package / Flutter plugin support). No src/ imports.
 *
 * Layout: `<root>/project` (pubspec.yaml, lib/my_lib.dart, bin/main.dart, `.maestrokit/config.yml` with `DART_CONFIG` commands,
 * no package.json), `<root>/bin` (a fake `dart` for sh and cmd.exe — put it first on PATH), `<root>/out` (what the fake prints).
 * `dart <sub> …` appends `<sub> <args…>` to `<root>/dart.log`, prints `out/<sub>.txt` and exits with `out/<sub>.code`
 * (default: 1 when it printed something, else 0). No output file → a passing run (real Dart 3.14 texts).
 */
const DART_JS = `const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const sub = args[0] || '';
fs.appendFileSync(path.join(root, 'dart.log'), args.join(' ') + '\\n');
const out = path.join(root, 'out', sub + '.txt');
const codeFile = path.join(root, 'out', sub + '.code');
const text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : (sub === 'analyze' ? 'Analyzing project...\\nNo issues found!\\n' : '00:00 +1: All tests passed!\\n');
process.stdout.write(text);
const code = fs.existsSync(codeFile) ? Number(fs.readFileSync(codeFile, 'utf8').trim()) : fs.existsSync(out) && text.trim() !== '' ? 1 : 0;
process.exit(code);
`;

/**
 * config.yml with the Dart commands (what the old Dart profile seeded: lint `dart analyze`, typecheck covered by lint, test `dart test`).
 * Changed for git-required init (BR6): verify has no stack.yaml step; the commands come from config.yml.
 */
export const DART_CONFIG = [
  'keepSpecs: 0',
  'language: auto',
  'commands:',
  '  lint: dart analyze',
  '  typecheck: { skip: covered by lint }',
  '  test: dart test',
  '',
].join('\n');

export interface DartPackage {
  readonly root: string;
  readonly dir: string;
  readonly binDir: string;
  /** `dart` calls in order, e.g. `analyze`, `test` */
  calls(): Promise<string[]>;
  /** sets what `dart <sub>` prints (and its exit code); undefined text = passing run */
  output(sub: 'analyze' | 'test', text: string | undefined, code?: number): Promise<void>;
}

export async function setupDartPackage(): Promise<DartPackage> {
  const root = await makeTempDir('mk-dart-verify-');
  const dir = path.join(root, 'project');
  const binDir = path.join(root, 'bin');
  const outDir = path.join(root, 'out');
  for (const d of [path.join(dir, '.maestrokit'), path.join(dir, 'lib'), path.join(dir, 'bin'), binDir, outDir]) await mkdir(d, { recursive: true });
  await writeFile(path.join(dir, 'pubspec.yaml'), DART_PUBSPEC);
  await writeFile(path.join(dir, 'lib', 'my_lib.dart'), 'int add(int a, int b) => a + b;\n');
  await writeFile(path.join(dir, 'bin', 'main.dart'), "import 'package:my_lib/my_lib.dart';\n\nvoid main() => print(add(1, 2));\n");
  await writeFile(path.join(dir, '.maestrokit', 'config.yml'), DART_CONFIG);

  await writeFile(path.join(binDir, 'dart.js'), DART_JS);
  const unix = path.join(binDir, 'dart');
  await writeFile(unix, '#!/bin/sh\nexec node "$(dirname "$0")/dart.js" "$@"\n');
  await chmod(unix, 0o755);
  await writeFile(path.join(binDir, 'dart.cmd'), '@node "%~dp0dart.js" %*\r\n');

  return {
    root,
    dir,
    binDir,
    async calls() {
      try {
        return (await readFile(path.join(root, 'dart.log'), 'utf8')).split(/\r?\n/).filter((l) => l !== '');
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
