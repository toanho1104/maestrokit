import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { ALWAYS_ALLOW } from '../../src/core/claude-settings.js';
import { loadStackProfiles } from '../../src/core/stack.js';
import { DART_PROFILE_PATH, FLUTTER_PROFILE_PATH } from '../helpers/pubspec.js';
import { REPO_ROOT } from '../helpers/temp.js';

// spec 2026-12-01-init-allowlist AC9 (BR2): the shipped profiles carry the allow_commands prefixes, all safe.
interface RawVariant { allow_commands?: unknown }
interface RawProfile { allow_commands?: unknown; variants: Record<string, RawVariant> }
const RN_PROFILE = path.join(REPO_ROOT, 'tech', 'frameworks', 'react-native', 'stack.yaml');
const load = async (file: string): Promise<RawProfile> => parse(await readFile(file, 'utf8')) as RawProfile;
const sorted = (v: unknown): unknown => (Array.isArray(v) ? [...(v as string[])].sort() : v);

const FORBIDDEN = ['build', 'publish', 'submit', 'install', 'add', 'rm', 'push', 'commit', 'reset'];

describe('shipped stack profiles — allow_commands (AC9, BR2)', () => {
  it('AC9: react-native profile lists the RN prefixes', async () => {
    const rn = await load(RN_PROFILE);
    expect(sorted(rn.allow_commands)).toEqual(
      ['npx tsc', 'npx jest', 'npx eslint', 'npm test', 'npm run test', 'npm run typecheck', 'npm run lint'].sort(),
    );
  });

  it('AC9: the expo variant adds only "npx expo lint"; bare adds nothing', async () => {
    const rn = await load(RN_PROFILE);
    expect(rn.variants.expo?.allow_commands).toEqual(['npx expo lint']);
    expect(rn.variants.bare?.allow_commands ?? []).toEqual([]);
  });

  it('AC9: flutter profile lists flutter analyze, flutter test, dart format', async () => {
    const fl = await load(FLUTTER_PROFILE_PATH);
    expect(sorted(fl.allow_commands)).toEqual(['dart format', 'flutter analyze', 'flutter test']);
    expect(fl.variants.app?.allow_commands ?? []).toEqual([]);
    // spec 2026-12-01-dart-plugin-basic (P6): the plugin variant adds no rule either
    expect(fl.variants.plugin?.allow_commands ?? []).toEqual([]);
  });

  // spec 2026-12-01-dart-plugin-basic AC4 (BR3)
  it('AC4: dart profile lists dart analyze, dart test, dart format; the package variant adds nothing', async () => {
    const d = await load(DART_PROFILE_PATH);
    expect(sorted(d.allow_commands)).toEqual(['dart analyze', 'dart format', 'dart test']);
    expect(d.variants.package?.allow_commands ?? []).toEqual([]);
  });

  // Changed in spec 2026-12-01-dart-plugin-basic (P2): the dart profile loads after the frameworks.
  it('AC9: the shipped profiles still load through the schema', async () => {
    const all = await loadStackProfiles(REPO_ROOT);
    expect(all.map((p) => p.id)).toEqual(['flutter', 'react-native', 'dart']);
  });

  it('AC9: no shipped rule installs, builds, publishes, deletes or writes git history', async () => {
    const prefixes: string[] = [];
    for (const file of [RN_PROFILE, FLUTTER_PROFILE_PATH, DART_PROFILE_PATH]) {
      const p = await load(file);
      for (const list of [p.allow_commands, ...Object.values(p.variants).map((v) => v.allow_commands)]) {
        if (Array.isArray(list)) prefixes.push(...(list as string[]));
      }
    }
    const rules = [...ALWAYS_ALLOW, ...prefixes];
    expect(prefixes.length).toBeGreaterThan(0);
    for (const rule of rules) {
      for (const word of FORBIDDEN) expect(rule, `${rule} contains "${word}"`).not.toMatch(new RegExp(`\\b${word}\\b`, 'i'));
      expect(rule, rule).not.toMatch(/[;&|`$><]/);
    }
  });
});
