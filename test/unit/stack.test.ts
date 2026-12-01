import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { detectStack, loadStackProfiles, pubspecKind } from '../../src/core/stack.js';
import {
  DART_PUBSPEC,
  DEV_ONLY_FLUTTER_PUBSPEC,
  FLUTTER_APP_PUBSPEC,
  FLUTTER_PLUGIN_PUBSPEC,
} from '../helpers/pubspec.js';
import { REPO_ROOT } from '../helpers/temp.js';

const profiles = () => loadStackProfiles(REPO_ROOT);

describe('loadStackProfiles', () => {
  // Changed in spec 2026-12-01-dart-plugin-basic (P2): tech/languages/*/stack.yaml loads too, after the frameworks.
  it('P2: loads flutter and react-native from tech/frameworks/, then dart from tech/languages/', async () => {
    const all = await profiles();
    expect(all.map((p) => p.id)).toEqual(['flutter', 'react-native', 'dart']);
  });
});

describe('detectStack (BR3, D211)', () => {
  it('AC1: react-native in dependencies without expo → react-native / bare', async () => {
    const stack = detectStack({ dependencies: { 'react-native': '0.81.0' } }, await profiles());
    expect(stack).toMatchObject({ id: 'react-native', variant: 'bare' });
    expect(stack?.profile.id).toBe('react-native');
  });

  it('AC1: react-native only in devDependencies counts', async () => {
    const stack = detectStack({ devDependencies: { 'react-native': '0.81.0' } }, await profiles());
    expect(stack).toMatchObject({ id: 'react-native', variant: 'bare' });
  });

  it('AC2: react-native + expo → react-native / expo', async () => {
    const stack = detectStack({ dependencies: { 'react-native': '0.81.0', expo: '~54.0.0' } }, await profiles());
    expect(stack).toMatchObject({ id: 'react-native', variant: 'expo' });
  });

  it('AC2: expo in devDependencies also selects the expo variant', async () => {
    const stack = detectStack(
      { dependencies: { 'react-native': '0.81.0' }, devDependencies: { expo: '~54.0.0' } },
      await profiles(),
    );
    expect(stack?.variant).toBe('expo');
  });

  it.each([
    ['no dependencies', {}],
    ['a Node project', { dependencies: { commander: '^14.0.0' } }],
    ['expo without react-native', { dependencies: { expo: '~54.0.0' } }],
  ])('AC3: %s → no stack (null)', async (_label, manifest) => {
    expect(detectStack(manifest, await profiles())).toBeNull();
  });

  it('AC4: no package.json (null manifest) → no stack', async () => {
    expect(detectStack(null, await profiles())).toBeNull();
  });

  it('AC3: no profiles at all → no stack', () => {
    expect(detectStack({ dependencies: { 'react-native': '0.81.0' } }, [])).toBeNull();
  });
});

// spec 2026-12-01-flutter-init (BR1, BR7, P3, P4)
const pubspec = (text: string) => parse(text) as Parameters<typeof pubspecKind>[0];

describe('pubspecKind (BR1, P3)', () => {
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

describe('detectStack with a pubspec (BR1, BR7, AC10)', () => {
  it('AC10: Flutter app pubspec, no package.json → flutter / app', async () => {
    const stack = detectStack(null, await profiles(), pubspec(FLUTTER_APP_PUBSPEC));
    expect(stack).toMatchObject({ id: 'flutter', variant: 'app' });
    expect(stack?.profile.id).toBe('flutter');
  });

  // Changed in spec 2026-12-01-dart-plugin-basic (BR1): a pubspec without the Flutter SDK dependency is a Dart package,
  // a plugin is the flutter/plugin variant (the P10 tests expected null for these).
  it('AC1: Flutter plugin pubspec → flutter / plugin with the Flutter profile', async () => {
    const stack = detectStack(null, await profiles(), pubspec(FLUTTER_PLUGIN_PUBSPEC));
    expect(stack).toMatchObject({ id: 'flutter', variant: 'plugin' });
    expect(stack?.profile.id).toBe('flutter');
  });

  it.each([
    ['a pure Dart pubspec', DART_PUBSPEC],
    ['Flutter SDK under dev_dependencies only', DEV_ONLY_FLUTTER_PUBSPEC],
  ])('AC3: %s → dart / package with the Dart profile', async (_label, text) => {
    const stack = detectStack(null, await profiles(), pubspec(text));
    expect(stack).toMatchObject({ id: 'dart', variant: 'package' });
    expect(stack?.profile.id).toBe('dart');
  });

  it('AC3: an empty pubspec ({}) → dart / package', async () => {
    expect(detectStack(null, await profiles(), {})).toMatchObject({ id: 'dart', variant: 'package' });
  });

  it('AC2: Flutter app pubspec → still flutter / app (plugin variant is not taken)', async () => {
    expect(detectStack(null, await profiles(), pubspec(FLUTTER_APP_PUBSPEC))).toMatchObject({ id: 'flutter', variant: 'app' });
  });

  it('P2: package.json without react-native + pure Dart pubspec → dart (package.json first, then pubspec)', async () => {
    const stack = detectStack({ dependencies: { commander: '^14.0.0' } }, await profiles(), pubspec(DART_PUBSPEC));
    expect(stack).toMatchObject({ id: 'dart', variant: 'package' });
  });

  it('P2: react-native package.json + pure Dart pubspec → react-native wins', async () => {
    const stack = detectStack({ dependencies: { 'react-native': '0.81.0' } }, await profiles(), pubspec(DART_PUBSPEC));
    expect(stack).toMatchObject({ id: 'react-native', variant: 'bare' });
  });

  it('AC10: a pubspec passed explicitly as null keeps the package.json-only behavior', async () => {
    expect(detectStack(null, await profiles(), null)).toBeNull();
    expect(detectStack({ dependencies: { 'react-native': '0.81.0' } }, await profiles(), null)).toMatchObject({
      id: 'react-native',
      variant: 'bare',
    });
  });

  it('AC7: react-native package.json + Flutter pubspec → react-native wins (package.json first)', async () => {
    const stack = detectStack(
      { dependencies: { 'react-native': '0.81.0' } },
      await profiles(),
      pubspec(FLUTTER_APP_PUBSPEC),
    );
    expect(stack).toMatchObject({ id: 'react-native', variant: 'bare' });
  });

  it('AC7: package.json without react-native + Flutter pubspec → flutter (falls back to pubspec)', async () => {
    const stack = detectStack(
      { dependencies: { commander: '^14.0.0' } },
      await profiles(),
      pubspec(FLUTTER_APP_PUBSPEC),
    );
    expect(stack).toMatchObject({ id: 'flutter', variant: 'app' });
  });

  it('AC10: a package.json listing a "flutter" dependency is not a Flutter app', async () => {
    expect(detectStack({ dependencies: { flutter: '1.0.0' } }, await profiles())).toBeNull();
  });
});
