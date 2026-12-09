import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMap, findName } from '@maestrokit/core/code-map.js';
import type { CodeProject, MapFile } from '../helpers/code-project.js';
import { DART_FIXTURE_SOURCES, setupDartProject } from '../helpers/dart-project.js';
import { DART_PUBSPEC, INVALID_YAML_PUBSPEC } from '../helpers/pubspec.js';
import { makeTempDir, readJson, removeDir, writeText } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// Dart reader · AC4 (BR1, BR2), AC5 (BR6), AC7 (BR7) on fixtures/flutter-app.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(o: { stack?: boolean; pubspec?: string | null } = {}): Promise<CodeProject> {
  const p = await setupDartProject(o);
  cleanup.push(p.root);
  return p;
}
const MAP_FILE = ['.maestrokit', 'knowledge', 'map', 'files.json'];
const mapFile = (p: CodeProject): Promise<MapFile> => readJson<MapFile>(path.join(p.dir, ...MAP_FILE));
const entry = (m: MapFile, file: string) => m.files.find((f) => f.path === file);
const imp = (m: MapFile, file: string, specifier: string) => entry(m, file)?.imports.find((i) => i.specifier === specifier);

/** Files every case adds that BR2 must leave out: other folders, ignored places, non-Dart files under lib/. */
async function addNoise(p: CodeProject): Promise<void> {
  for (const rel of [
    'tool/generate.dart',
    'integration_test/app_test.dart',
    'build/app/generated.dart',
    '.dart_tool/flutter_build/dart_plugin_registrant.dart',
    'android/app/src/main/kotlin/Registrant.dart',
    'ios/Runner/GeneratedPluginRegistrant.dart',
    'lib/src/helper.ts',
    'web/index.js',
  ]) {
    await p.write(rel, 'class Noise {}\n');
  }
  await p.write('lib/l10n/app_en.arb', '{ "hello": "Hello" }\n');
  await p.write('lib/assets/data.json', '{}\n');
}

describe.each([
  // Changed for git-required init (BR6): a leftover stack.yaml is ignored; both rows use the default Dart globs.
  { label: 'with a leftover .maestrokit/stack.yaml (Flutter profile)', stack: true },
  { label: 'without stack.yaml (pubspec.yaml only)', stack: false },
])('buildMap in a Flutter app — $label (BR1, BR2, AC4)', ({ stack }) => {
  it('AC4: files.json names reader dart-regex', async () => {
    const p = await project({ stack });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.reader ?? m.files[0]?.reader).toBe('dart-regex');
  });

  // Changed for git-required init (TEST-DISPUTE D1): one default for Flutter and Dart, bin/ included.
  it('AC4 (BR2): only the .dart files under lib/, bin/ and test/, sorted', async () => {
    const p = await project({ stack });
    await addNoise(p);
    await p.write('bin/cli.dart', 'class Cli {}\n');
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.files.map((f) => f.path)).toEqual(['bin/cli.dart', ...DART_FIXTURE_SOURCES]);
  });

  it('AC4: entries carry Dart facts — CounterPage is a type of counter_page.dart', async () => {
    const p = await project({ stack });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(entry(m, 'lib/src/counter/counter_page.dart')?.exports).toEqual(
      expect.arrayContaining([
        // exports now also carry a `signature` (code map md): match on name and kind only
        expect.objectContaining({ name: 'CounterPage', kind: 'type' }),
        expect.objectContaining({ name: 'CounterPageArgs', kind: 'type' }),
      ]),
    );
    expect(entry(m, 'lib/src/counter/counter_page.dart')?.exports.map((e) => e.name)).not.toContain('_CounterPageState');
  });

  it('AC4 (BR5): package:my_app/… imports resolve to lib/…, relative ones to the file, packages to null', async () => {
    const p = await project({ stack });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(imp(m, 'lib/main.dart', 'package:my_app/counter.dart')?.resolved).toBe('lib/counter.dart');
    expect(imp(m, 'lib/main.dart', 'package:my_app/src/theme.dart')).toEqual({ specifier: 'package:my_app/src/theme.dart', names: ['appTheme'], resolved: 'lib/src/theme.dart' });
    expect(imp(m, 'lib/main.dart', 'package:flutter/material.dart')?.resolved).toBeNull();
    expect(imp(m, 'lib/src/settings/settings_page.dart', '../theme.dart')?.resolved).toBe('lib/src/theme.dart');
    expect(imp(m, 'lib/src/routes.dart', 'counter/counter_page.dart')?.resolved).toBe('lib/src/counter/counter_page.dart');
    expect(imp(m, 'test/counter_page_test.dart', 'package:my_app/src/counter/counter_page.dart')?.resolved).toBe('lib/src/counter/counter_page.dart');
  });

  it('AC4 (BR3): the barrel lib/counter.dart re-exports * from its part of the tree', async () => {
    const p = await project({ stack });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(entry(m, 'lib/counter.dart')?.exports).toEqual([{ name: '*', kind: 'reexport', from: 'src/counter/counter_page.dart' }]);
    expect(imp(m, 'lib/counter.dart', 'src/counter/counter_page.dart')?.resolved).toBe('lib/src/counter/counter_page.dart');
  });

  it('AC4: a second run with nothing changed re-reads nothing', async () => {
    const p = await project({ stack });
    const first = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(first.reRead).toBe(DART_FIXTURE_SOURCES.length);
    const second = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(second.reRead).toBe(0);
  });
});

describe('buildMap — reader choice (BR1)', () => {
  // Changed for git-required init (BR6, AC7): Dart = pubspec.yaml and no package.json; a leftover stack.yaml `language: dart` no longer wins.
  it('AC7 (BR1): a leftover stack.yaml language dart + a package.json in the same folder → not the Dart reader', async () => {
    const p = await project({ stack: true });
    await p.write('package.json', '{ "name": "tooling", "private": true }\n');
    await p.write('scripts/build.ts', 'export const build = 1;\n');
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.reader).not.toBe('dart-regex');
    expect(m.files.map((f) => f.path)).toEqual(['scripts/build.ts']);
  });

  it('AC8 (BR1): no stack.yaml, pubspec.yaml and package.json → not the Dart reader (as today)', async () => {
    const p = await project({ stack: false });
    await p.write('package.json', '{ "name": "tooling", "private": true }\n');
    await p.write('scripts/build.ts', 'export const build = 1;\n');
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.reader).not.toBe('dart-regex');
    expect(m.files.map((f) => f.path)).toEqual(['scripts/build.ts']);
  });

  // Changed for git-required init (BR6, AC7): the stack.yaml language is not read; pubspec.yaml and no package.json → Dart.
  it('AC7 (BR1): a leftover stack.yaml with another language is ignored — pubspec.yaml, no package.json → the Dart reader', async () => {
    const p = await project({ stack: false });
    await p.write('.maestrokit/stack.yaml', 'id: expo\nlanguage: typescript\nsource_globs: ["src/**/*.ts"]\n');
    await p.write('src/a.ts', 'export const a = 1;\n');
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.reader).toBe('dart-regex');
    expect(m.files.map((f) => f.path)).toEqual([...DART_FIXTURE_SOURCES]);
  });
});

describe('buildMap — pubspec without a usable name (BR7, AC7)', () => {
  const NO_NAME = 'description: no name here\nenvironment:\n  sdk: ^3.5.0\ndependencies:\n  flutter:\n    sdk: flutter\n';

  it.each([
    { label: 'no name key', pubspec: NO_NAME },
    { label: 'name is not a string', pubspec: `name:\n  - a\n  - b\n${NO_NAME}` },
    { label: 'invalid YAML', pubspec: INVALID_YAML_PUBSPEC },
  ])('AC7: $label → map still written (stack.yaml present), package:my_app URIs resolve to null', async ({ pubspec }) => {
    const p = await project({ stack: true, pubspec });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.reader).toBe('dart-regex');
    expect(m.files.map((f) => f.path)).toEqual([...DART_FIXTURE_SOURCES]);
    expect(imp(m, 'lib/main.dart', 'package:my_app/counter.dart')?.resolved).toBeNull();
    // relative URIs do not need the package name
    expect(imp(m, 'lib/src/settings/settings_page.dart', '../theme.dart')?.resolved).toBe('lib/src/theme.dart');
  });

  it('AC7: no pubspec name and no stack.yaml → still the Dart reader, map written', async () => {
    const p = await project({ stack: false, pubspec: NO_NAME });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(m.reader).toBe('dart-regex');
    expect(imp(m, 'lib/main.dart', 'package:my_app/counter.dart')?.resolved).toBeNull();
  });

  it('AC7: a pubspec name of another package → package:my_app URIs null', async () => {
    const p = await project({ stack: true, pubspec: `name: other_app\n${NO_NAME}` });
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    const m = await mapFile(p);
    expect(imp(m, 'lib/main.dart', 'package:my_app/counter.dart')?.resolved).toBeNull();
  });
});

// fixtures/flutter-app: counter_page.dart defines CounterPage; lib/counter.dart re-exports it (bare export);
// main.dart imports it through the barrel; test/counter_page_test.dart imports it directly with `show CounterPage`;
// routes.dart imports only CounterPageArgs; settings_page.dart imports only the theme.
describe('findName in a Flutter app (BR6, AC5)', () => {
  it('AC5: CounterPage → the defining file (kind type)', async () => {
    const p = await project({ stack: true });
    const { map } = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(findName(map, 'CounterPage').definitions).toEqual([{ file: 'lib/src/counter/counter_page.dart', kind: 'type' }]);
  });

  it('AC5: CounterPage → the direct importer (show) and the one through the barrel', async () => {
    const p = await project({ stack: true });
    const { map } = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(findName(map, 'CounterPage').importers).toEqual(['lib/main.dart', 'test/counter_page_test.dart']);
  });

  it('AC5 (BR6): a file whose show list names another class is not an importer', async () => {
    const p = await project({ stack: true });
    const { map } = await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(findName(map, 'CounterPage').importers).not.toContain('lib/src/routes.dart');
    expect(findName(map, 'CounterPageArgs').importers).toContain('lib/src/routes.dart');
  });

  it('AC5 (BR6): a top-level value is found with its importers (relative import, *)', async () => {
    const p = await project({ stack: true });
    const { map } = await buildMap({ name: maestrokit.name, cwd: p.dir });
    const r = findName(map, 'appTheme');
    expect(r.definitions).toEqual([{ file: 'lib/src/theme.dart', kind: 'value' }]);
    expect(r.importers).toEqual(['lib/main.dart', 'lib/src/settings/settings_page.dart']);
  });
});

// Dart package / Flutter plugin support AC8 (BR7): a pure Dart package with the Dart profile uses the Dart reader, bin/ included.
// Changed for git-required init (BR6, AC7): no stack.yaml — the Dart reader's default globs must cover bin/ (as the Dart profile did).
describe('buildMap in a Dart package (BR7, AC8)', () => {
  async function dartPackage(): Promise<CodeProject> {
    const root = await makeTempDir('mk-dart-pkg-');
    cleanup.push(root);
    const dir = path.join(root, 'project');
    const abs = (rel: string): string => path.join(dir, ...rel.split('/'));
    const p: CodeProject = { root, dir, abs, write: (rel, text) => writeText(abs(rel), text) };
    await p.write('pubspec.yaml', DART_PUBSPEC);
    await p.write('lib/my_lib.dart', "export 'src/calc.dart';\n");
    await p.write('lib/src/calc.dart', 'class Calc {\n  int add(int a, int b) => a + b;\n}\n');
    await p.write('bin/main.dart', "import 'package:my_lib/my_lib.dart';\n\nvoid main() => print(Calc().add(1, 2));\n");
    await p.write('test/calc_test.dart', "import 'package:my_lib/src/calc.dart';\nimport 'package:test/test.dart';\n\nvoid main() {}\n");
    await p.write('tool/gen.dart', 'class Gen {}\n');
    return p;
  }

  it('AC8: files.json names reader dart-regex', async () => {
    const p = await dartPackage();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect((await mapFile(p)).reader).toBe('dart-regex');
  });

  it('AC8: bin/, lib/ and test/ .dart files are mapped (default Dart globs, no stack.yaml), tool/ is not', async () => {
    const p = await dartPackage();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect((await mapFile(p)).files.map((f) => f.path)).toEqual(['bin/main.dart', 'lib/my_lib.dart', 'lib/src/calc.dart', 'test/calc_test.dart']);
  });

  it('AC8: package:my_lib/… in bin/main.dart resolves to lib/', async () => {
    const p = await dartPackage();
    await buildMap({ name: maestrokit.name, cwd: p.dir });
    expect(imp(await mapFile(p), 'bin/main.dart', 'package:my_lib/my_lib.dart')?.resolved).toBe('lib/my_lib.dart');
  });
});
