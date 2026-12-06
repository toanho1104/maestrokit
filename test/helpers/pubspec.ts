import path from 'node:path';
import { REPO_ROOT } from './temp.js';

/**
 * pubspec.yaml texts for the Flutter cases (Flutter init).
 * Kept as strings (not fixture folders) so fixtures/minimal keeps its five RN cases (TC5a).
 */

/** A Flutter app: `dependencies.flutter.sdk: flutter`, no `flutter.plugin` (BR1). */
export const FLUTTER_APP_PUBSPEC = `name: my_app
description: A Flutter app.
publish_to: none
version: 1.0.0+1

environment:
  sdk: ^3.5.0

dependencies:
  flutter:
    sdk: flutter
  cupertino_icons: ^1.0.8

dev_dependencies:
  flutter_test:
    sdk: flutter
  flutter_lints: ^4.0.0

flutter:
  uses-material-design: true
`;

/** A Flutter plugin package: Flutter SDK dependency and a `flutter.plugin` mapping (BR5). */
export const FLUTTER_PLUGIN_PUBSPEC = `name: my_plugin
description: A Flutter plugin.
version: 0.0.1

environment:
  sdk: ^3.5.0
  flutter: ">=3.3.0"

dependencies:
  flutter:
    sdk: flutter
  plugin_platform_interface: ^2.0.2

dev_dependencies:
  flutter_test:
    sdk: flutter

flutter:
  plugin:
    platforms:
      android:
        package: com.example.my_plugin
        pluginClass: MyPlugin
      ios:
        pluginClass: MyPlugin
`;

/** A pure Dart package: no Flutter SDK dependency (BR5). */
export const DART_PUBSPEC = `name: my_lib
description: A pure Dart package.
version: 1.0.0

environment:
  sdk: ^3.5.0

dependencies:
  path: ^1.9.0

dev_dependencies:
  test: ^1.25.0
`;

/** Flutter SDK only under dev_dependencies (AC10: not an app). */
export const DEV_ONLY_FLUTTER_PUBSPEC = `name: odd
environment:
  sdk: ^3.5.0
dependencies:
  path: ^1.9.0
dev_dependencies:
  flutter:
    sdk: flutter
`;

/** Not valid YAML (BR6): an unclosed flow mapping. */
export const INVALID_YAML_PUBSPEC = 'name: broken\ndependencies: { flutter: { sdk: flutter }\n';

/** Valid YAML whose document is not a mapping (BR6). */
export const LIST_PUBSPEC = '- just\n- a list\n';

/** Minimal Dart source so the project looks like an app. */
export const MAIN_DART = "import 'package:flutter/material.dart';\n\nvoid main() => runApp(const SizedBox());\n";

/** Core skills of the Flutter profile (BR2). */
export const FLUTTER_CORE_SKILLS = ['dart-core', 'flutter-core', 'flutter-testing'] as const;

/** The Flutter / Dart stack profiles as older installs copied them (fixtures/legacy/); the package no longer ships them (git-required init BR2). */
export const FLUTTER_PROFILE_PATH = path.join(REPO_ROOT, 'fixtures', 'legacy', 'flutter-stack.yaml');

/** Dart package profile (Dart package / Flutter plugin support BR3). */
export const DART_PROFILE_PATH = path.join(REPO_ROOT, 'fixtures', 'legacy', 'dart-stack.yaml');

/** Stack skills installed for a Flutter plugin (BR2) and a pure Dart package (BR3). */
export const PLUGIN_STACK_SKILLS = ['dart-core', 'flutter-testing'] as const;
export const DART_STACK_SKILLS = ['dart-core'] as const;

// Changed in Dart package / Flutter plugin support (BR4): the dart/plugin warnings replace the older "no stack" ones.
export const PUBSPEC_WARNINGS = {
  none: 'no package.json or pubspec.yaml here — installed without stack skills',
  dart: 'pure Dart packages have basic support only (dart-core)',
  plugin: 'Flutter plugins have basic support only (dart-core, flutter-testing)',
  rnMissing: 'no React Native or Expo project found in package.json — installed without stack skills',
} as const;

/** Older "no stack" warnings that BR4 removes; asserted absent. */
export const OLD_PUBSPEC_WARNINGS = [
  'no Flutter app found in pubspec.yaml',
  'Flutter plugins are not supported yet',
] as const;

export const INVALID_PUBSPEC_MESSAGE = 'pubspec.yaml is not valid YAML';
export const INVALID_PUBSPEC_HINT = 'Fix pubspec.yaml, then run maestrokit init again.';
