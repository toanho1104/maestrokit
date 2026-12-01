import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { FLUTTER_PROFILE_PATH } from '../helpers/pubspec.js';
import { REPO_ROOT } from '../helpers/temp.js';

// spec 2026-12-01-flutter-verify, AC8 (BR2, P5): the shipped Flutter profile tells verify that the analyzer covers typecheck.
interface Profile { commands?: Record<string, unknown> }
const load = async (file: string): Promise<Profile> => parse(await readFile(file, 'utf8')) as Profile;

describe('shipped stack profiles — typecheck_covered_by (AC8)', () => {
  it('AC8: tech/frameworks/flutter/stack.yaml has commands.typecheck_covered_by: lint', async () => {
    expect((await load(FLUTTER_PROFILE_PATH)).commands?.typecheck_covered_by).toBe('lint');
  });

  it('AC8: the Flutter profile keeps lint = flutter analyze and test_all = flutter test (BR1)', async () => {
    const c = (await load(FLUTTER_PROFILE_PATH)).commands;
    expect(c).toMatchObject({ lint: 'flutter analyze', test_all: 'flutter test' });
  });

  it('AC2: the React Native profile has no typecheck_covered_by (RN unchanged)', async () => {
    const rn = await load(path.join(REPO_ROOT, 'tech', 'frameworks', 'react-native', 'stack.yaml'));
    expect(rn.commands).not.toHaveProperty('typecheck_covered_by');
  });
});
