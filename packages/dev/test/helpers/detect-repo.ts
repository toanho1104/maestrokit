import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { gitCommitAll, gitInit } from './git.js';
import { FLUTTER_APP_PUBSPEC, FLUTTER_PLUGIN_PUBSPEC } from './pubspec.js';
import { makeTempDir, writeText } from './temp.js';

/**
 * Temp git repos for `detect` / `skills add` (no src/ imports, so CLI tests can use them).
 * Every repo is `<root>/repo`; remove `<root>` in afterEach.
 */

export interface DetectRepo {
  readonly root: string;
  readonly dir: string;
}

export const MOBILE_PACKAGE_JSON = `${JSON.stringify(
  {
    name: 'mobile',
    private: true,
    dependencies: { expo: '~52.0.0', 'react-native': '0.76.0' },
    devDependencies: { jest: '^29.7.0' },
  },
  null,
  2,
)}\n`;

export const GO_MOD = 'module example.com/backend\n\ngo 1.22\n';

/** The AC2/AC3 repo: 6 .ts (mobile/src 4, mobile/app 2), 3 .go (backend/internal 2, backend/cmd 1), 1 .py (untracked). */
export const MIXED_FILES: Readonly<Record<string, string>> = {
  'README.md': '# mixed\n',
  '.gitignore': 'secret/\n',
  'mobile/package.json': MOBILE_PACKAGE_JSON,
  'mobile/src/app.ts': 'export const a = 1;\n',
  'mobile/src/my file.ts': 'export const b = 1;\n',
  'mobile/src/c.ts': 'export const c = 1;\n',
  'mobile/src/d.ts': 'export const d = 1;\n',
  'mobile/app/e.ts': 'export const e = 1;\n',
  'mobile/app/f.ts': 'export const f = 1;\n',
  'backend/go.mod': GO_MOD,
  'backend/internal/a.go': 'package internal\n',
  'backend/internal/b.go': 'package internal\n',
  'backend/cmd/main.go': 'package main\n',
};

/** Not counted: ignored by .gitignore (BR1). */
export const IGNORED_FILES: Readonly<Record<string, string>> = {
  'secret/x.ts': 'export const x = 1;\n',
  'secret/y.py': 'print(1)\n',
};

/** Not counted: vendored / generated paths of the skip list (BR1), committed on purpose. */
export const VENDORED_FILES: Readonly<Record<string, string>> = {
  'vendor/github.com/x/y.go': 'package y\n',
  'mobile/node_modules/react/index.ts': 'export {};\n',
  'mobile/node_modules/react/package.json': '{"name":"react","dependencies":{"loose-envify":"1"}}\n',
  'mobile/ios/Pods/A/a.swift': 'import Foundation\n',
  'mobile/android/app/build/gen/R.java': 'class R {}\n',
  'dist/bundle.js': 'console.log(1);\n',
  'lib/models.g.dart': '// generated\n',
  'lib/m.freezed.dart': '// generated\n',
  'web/app.min.js': 'console.log(1);\n',
  'backend/api/api.pb.go': 'package api\n',
};

/** Untracked (not ignored) — must be counted (BR1). */
export const UNTRACKED_FILES: Readonly<Record<string, string>> = {
  'scripts/tools/gen.py': 'print("gen")\n',
};

async function writeAll(dir: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [rel, text] of Object.entries(files)) await writeText(path.join(dir, ...rel.split('/')), text);
}

/** A git repo with `committed` committed, then `untracked` written; `git: false` = no repo at all. */
export async function makeRepo(
  committed: Readonly<Record<string, string>>,
  options: { untracked?: Readonly<Record<string, string>>; git?: boolean } = {},
): Promise<DetectRepo> {
  const root = await makeTempDir('mk-detect-');
  const dir = path.join(root, 'repo');
  await mkdir(dir, { recursive: true }); // an empty file set still needs the folder
  await writeAll(dir, committed);
  if (options.git !== false) {
    await gitInit(dir);
    await gitCommitAll(dir);
  }
  await writeAll(dir, options.untracked ?? {});
  return { root, dir };
}

/** The full AC2/AC3 repo: mixed + ignored + vendored committed, the Python file untracked. */
export function makeMixedRepo(): Promise<DetectRepo> {
  return makeRepo({ ...MIXED_FILES, ...IGNORED_FILES, ...VENDORED_FILES }, { untracked: UNTRACKED_FILES });
}

export const FLUTTER_APP_FILES: Readonly<Record<string, string>> = {
  'pubspec.yaml': FLUTTER_APP_PUBSPEC,
  'lib/main.dart': 'void main() {}\n',
  'lib/src/home.dart': 'class Home {}\n',
  'test/widget_test.dart': 'void main() {}\n',
};

export const FLUTTER_PLUGIN_FILES: Readonly<Record<string, string>> = {
  'pubspec.yaml': FLUTTER_PLUGIN_PUBSPEC,
  'lib/my_plugin.dart': 'class MyPlugin {}\n',
  'lib/src/channel.dart': 'class Channel {}\n',
  'test/my_plugin_test.dart': 'void main() {}\n',
};

export const GO_ONLY_FILES: Readonly<Record<string, string>> = {
  'go.mod': 'module example.com/svc\n\ngo 1.22\n',
  'cmd/svc/main.go': 'package main\n',
  'internal/x/x.go': 'package x\n',
};

/** Every stack skill shipped in tech/ (requirements Scope). */
export const STACK_SKILLS = [
  'dart-core', 'eas', 'expo-core', 'expo-upgrade', 'flutter-core', 'flutter-testing', 'nextjs-core', 'rn-core', 'rn-testing', 'ts-core',
] as const;

/** What the AC2 repo must suggest (AC4). */
export const RN_SUGGESTIONS = ['eas', 'expo-core', 'expo-upgrade', 'rn-core', 'rn-testing', 'ts-core'] as const;
