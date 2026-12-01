import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CodeProject } from './code-project.js';
import { FLUTTER_PROFILE_PATH } from './pubspec.js';
import { makeTempDir, REPO_ROOT, writeText } from './temp.js';

/** fixtures/flutter-app/: a small Flutter app (package `my_app`) with a barrel (spec 2026-12-01-dart-reader). */
export const DART_FIXTURE = path.join(REPO_ROOT, 'fixtures', 'flutter-app');

/** Every `.dart` file under lib/ and test/ of fixtures/flutter-app (BR2), sorted. */
export const DART_FIXTURE_SOURCES: readonly string[] = [
  'lib/counter.dart',
  'lib/main.dart',
  'lib/src/counter/counter_page.dart',
  'lib/src/routes.dart',
  'lib/src/settings/settings_page.dart',
  'lib/src/theme.dart',
  'test/counter_page_test.dart',
];

/**
 * Copies fixtures/flutter-app/ into a new temp dir (no git, no package.json).
 * `stack: true` copies the shipped Flutter profile to `.maestrokit/stack.yaml` (as `init` does);
 * `pubspec` replaces pubspec.yaml (null removes it).
 */
export async function setupDartProject(o: { stack?: boolean; pubspec?: string | null } = {}): Promise<CodeProject> {
  const root = await makeTempDir('mk-dart-');
  const dir = path.join(root, 'project');
  await mkdir(dir, { recursive: true });
  await cp(DART_FIXTURE, dir, { recursive: true });
  if (o.stack === true) {
    await mkdir(path.join(dir, '.maestrokit'), { recursive: true });
    await writeFile(path.join(dir, '.maestrokit', 'stack.yaml'), await readFile(FLUTTER_PROFILE_PATH, 'utf8'));
  }
  if (o.pubspec !== undefined) {
    const file = path.join(dir, 'pubspec.yaml');
    if (o.pubspec === null) await rm(file, { force: true });
    else await writeFile(file, o.pubspec);
  }
  const abs = (rel: string): string => path.join(dir, ...rel.split('/'));
  return { root, dir, abs, write: (rel, text) => writeText(abs(rel), text) };
}
