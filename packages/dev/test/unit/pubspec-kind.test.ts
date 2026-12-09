import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { pubspecKind } from '@maestrokit/core/detect.js';
import { DART_PUBSPEC, DEV_ONLY_FLUTTER_PUBSPEC, FLUTTER_APP_PUBSPEC, FLUTTER_PLUGIN_PUBSPEC } from '../helpers/pubspec.js';

// Moved from test/unit/stack.test.ts for git-required init (stack profiles removed): src/core/stack.ts is deleted; `detect` (its only other user)
// keeps pubspecKind for the Flutter / Dart facts. detectStack / loadStackProfiles tests were removed with the stack profiles.

// Flutter init (BR1, BR7)
const pubspec = (text: string) => parse(text) as Parameters<typeof pubspecKind>[0];

describe('pubspecKind (BR1)', () => {
  it('AC10: Flutter SDK dependency without flutter.plugin → app', () => {
    expect(pubspecKind(pubspec(FLUTTER_APP_PUBSPEC))).toBe('app');
  });

  it('AC4: Flutter SDK dependency with a flutter.plugin mapping → plugin', () => {
    expect(pubspecKind(pubspec(FLUTTER_PLUGIN_PUBSPEC))).toBe('plugin');
  });

  it.each([
    ['a pure Dart package', DART_PUBSPEC],
    ['Flutter SDK only under dev_dependencies', DEV_ONLY_FLUTTER_PUBSPEC],
  ])('AC3: %s → dart', (_label, text) => {
    expect(pubspecKind(pubspec(text))).toBe('dart');
  });

  it.each([
    ['an empty pubspec', {}],
    ['dependencies.flutter as a string (odd file)', { dependencies: { flutter: 'any' } }],
    ['dependencies.flutter with another sdk', { dependencies: { flutter: { sdk: 'dart' } } }],
    ['flutter.plugin without the Flutter SDK dependency', { flutter: { plugin: { platforms: {} } } }],
  ])('AC3: %s → dart', (_label, value) => {
    expect(pubspecKind(value)).toBe('dart');
  });
});
