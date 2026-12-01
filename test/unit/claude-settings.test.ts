import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ALWAYS_ALLOW, allowRules, planSettings } from '../../src/core/claude-settings.js';
import { StackProfileSchema } from '../../src/core/schemas/stack.js';
import { detectStack, loadStackProfiles, type DetectedStack } from '../../src/core/stack.js';
import { DART_PUBSPEC, FLUTTER_APP_PUBSPEC, FLUTTER_PLUGIN_PUBSPEC } from '../helpers/pubspec.js';
import { exists, makeTempDir, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';

// spec 2026-12-01-init-allowlist — safe-command allowlist (BR1–BR4, plan P1, P2)

const ALWAYS = [
  'Bash(npx maestrokit:*)',
  'Bash(git status:*)',
  'Bash(git diff:*)',
  'Bash(git log:*)',
  'Bash(git show:*)',
  'Bash(git ls-files:*)',
];
const RN = ['npx tsc', 'npx jest', 'npx eslint', 'npm test', 'npm run test', 'npm run typecheck', 'npm run lint'].map(
  (p) => `Bash(${p}:*)`,
);
const EXPO = ['Bash(npx expo lint:*)'];
const FLUTTER = ['flutter analyze', 'flutter test', 'dart format'].map((p) => `Bash(${p}:*)`);
const DART = ['dart analyze', 'dart test', 'dart format'].map((p) => `Bash(${p}:*)`);
const INVALID_WARNING = '.claude/settings.local.json is not valid — no command rules added';

const profiles = () => loadStackProfiles(REPO_ROOT);
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function tempProject(): Promise<string> {
  const dir = await makeTempDir('mk-settings-');
  cleanup.push(dir);
  return dir;
}
const settingsFile = (dir: string): string => path.join(dir, '.claude', 'settings.local.json');

describe('ALWAYS_ALLOW (BR2)', () => {
  it('AC2: the always list is npx maestrokit + read-only git, in Claude Code Bash(<prefix>:*) form', () => {
    expect([...ALWAYS_ALLOW]).toEqual(ALWAYS);
  });
});

describe('allowRules (BR2, P2)', () => {
  it('AC1: RN Expo → always + RN + Expo rules, in that order', async () => {
    const stack = detectStack({ dependencies: { 'react-native': '0.81.0', expo: '~54.0.0' } }, await profiles());
    expect(allowRules(stack)).toEqual([...ALWAYS, ...RN, ...EXPO]);
  });

  it('AC1: RN bare → always + RN rules, no Expo rule', async () => {
    const stack = detectStack({ dependencies: { 'react-native': '0.81.0' } }, await profiles());
    expect(allowRules(stack)).toEqual([...ALWAYS, ...RN]);
  });

  it('AC2: Flutter app → always + Flutter rules', async () => {
    const stack = detectStack(null, await profiles(), parse(FLUTTER_APP_PUBSPEC) as Parameters<typeof detectStack>[2]);
    expect(stack?.id).toBe('flutter');
    expect(allowRules(stack)).toEqual([...ALWAYS, ...FLUTTER]);
  });

  // spec 2026-12-01-dart-plugin-basic AC4 (BR3)
  it('AC4: Dart package → always + dart analyze, dart test, dart format', async () => {
    const stack = detectStack(null, await profiles(), parse(DART_PUBSPEC) as Parameters<typeof detectStack>[2]);
    expect(stack?.id).toBe('dart');
    expect(allowRules(stack)).toEqual([...ALWAYS, ...DART]);
  });

  it('AC4: Flutter plugin → always + Flutter rules', async () => {
    const stack = detectStack(null, await profiles(), parse(FLUTTER_PLUGIN_PUBSPEC) as Parameters<typeof detectStack>[2]);
    expect(stack).toMatchObject({ id: 'flutter', variant: 'plugin' });
    expect(allowRules(stack)).toEqual([...ALWAYS, ...FLUTTER]);
  });

  it('AC2: no stack → only the always rules', () => {
    expect(allowRules(null)).toEqual(ALWAYS);
  });

  it('AC2: duplicates across always, profile and variant are dropped, first position kept (P2)', () => {
    const profile = StackProfileSchema.parse({
      id: 'x',
      detect: { manifest: 'package.json', dependency: 'x' },
      variants: { v: { detect: { otherwise: true }, allow_commands: ['npx x', 'git status'] } },
      core_skills: [],
      library_ecosystem: 'npm',
      allow_commands: ['git diff', 'npx x'],
    });
    const stack: DetectedStack = { id: 'x', variant: 'v', profile };
    expect(allowRules(stack)).toEqual([...ALWAYS, 'Bash(npx x:*)']);
  });
});

describe('StackProfileSchema allow_commands (P2)', () => {
  const base = {
    id: 'x',
    detect: { manifest: 'package.json', dependency: 'x' },
    variants: { v: { detect: { otherwise: true } } },
    core_skills: [],
    library_ecosystem: 'npm',
  };
  it('AC9: allow_commands is optional on the profile and on variants', () => {
    expect(StackProfileSchema.safeParse(base).success).toBe(true);
  });
  it('AC9: rejects allow_commands that is not a list of strings (profile)', () => {
    expect(StackProfileSchema.safeParse({ ...base, allow_commands: 'npx tsc' }).success).toBe(false);
    expect(StackProfileSchema.safeParse({ ...base, allow_commands: [1] }).success).toBe(false);
  });
  it('AC9: rejects allow_commands that is not a list of strings (variant)', () => {
    const variants = { v: { detect: { otherwise: true }, allow_commands: 'npx tsc' } };
    expect(StackProfileSchema.safeParse({ ...base, variants }).success).toBe(false);
  });
});

describe('planSettings (BR3, BR4, P1)', () => {
  const rules = [...ALWAYS, ...RN];

  it('AC1: no file → write plan: before null, text = { permissions: { allow } } with 2-space indent + newline, added = all rules', async () => {
    const dir = await tempProject();
    const plan = await planSettings(dir, rules);
    expect(plan.kind).toBe('write');
    if (plan.kind !== 'write') return;
    expect(path.resolve(dir, plan.path)).toBe(settingsFile(dir));
    expect(plan.before).toBeNull();
    expect(plan.text).toBe(json({ permissions: { allow: rules } }));
    expect(plan.added).toEqual(rules);
  });

  it('AC1: planning writes nothing (pure read + compute)', async () => {
    const dir = await tempProject();
    await planSettings(dir, rules);
    expect(await exists(path.join(dir, '.claude'))).toBe(false);
  });

  it('AC3: existing file → only missing rules appended; other keys, user rules and their order kept', async () => {
    const dir = await tempProject();
    const existing = {
      env: { FOO: '1' },
      permissions: { allow: ['Bash(make:*)', 'Bash(git status:*)'], deny: ['Bash(curl:*)'], defaultMode: 'default' },
      model: 'x',
    };
    const before = JSON.stringify(existing); // compact on purpose: the output is re-indented
    await writeText(settingsFile(dir), before);
    const plan = await planSettings(dir, rules);
    expect(plan.kind).toBe('write');
    if (plan.kind !== 'write') return;
    const added = rules.filter((r) => r !== 'Bash(git status:*)');
    expect(plan.before).toBe(before);
    expect(plan.added).toEqual(added);
    expect(plan.text).toBe(
      json({ ...existing, permissions: { ...existing.permissions, allow: ['Bash(make:*)', 'Bash(git status:*)', ...added] } }),
    );
    expect(await readFile(settingsFile(dir), 'utf8')).toBe(before);
  });

  it('AC3: file without permissions, or permissions without allow → allow is added, other keys kept', async () => {
    const dir = await tempProject();
    await writeText(settingsFile(dir), json({ env: { A: 'b' } }));
    const p1 = await planSettings(dir, ALWAYS);
    expect(p1.kind === 'write' && p1.text).toBe(json({ env: { A: 'b' }, permissions: { allow: ALWAYS } }));

    await writeFile(settingsFile(dir), json({ permissions: { deny: ['Bash(curl:*)'] } }));
    const p2 = await planSettings(dir, ALWAYS);
    expect(p2.kind === 'write' && p2.text).toBe(json({ permissions: { deny: ['Bash(curl:*)'], allow: ALWAYS } }));
  });

  it('AC8: every rule already present → kind none, nothing to write', async () => {
    const dir = await tempProject();
    await writeText(settingsFile(dir), json({ permissions: { allow: ['Bash(mine:*)', ...rules] } }));
    const plan = await planSettings(dir, rules);
    expect(plan.kind).toBe('none');
    expect(path.resolve(dir, plan.path)).toBe(settingsFile(dir));
  });

  it.each([
    ['not valid JSON', '{ "permissions": '],
    ['an empty file', ''],
    ['a JSON array at the top', '[]\n'],
    ['permissions as a list', json({ permissions: ['Bash(x:*)'] })],
    ['permissions as a string', json({ permissions: 'all' })],
    ['allow as a string', json({ permissions: { allow: 'Bash(x:*)' } })],
    ['allow as an object', json({ permissions: { allow: { a: 1 } } })],
  ])('AC4: %s → skip with the BR4 warning, file untouched', async (_label, text) => {
    const dir = await tempProject();
    await writeText(settingsFile(dir), text);
    const plan = await planSettings(dir, rules);
    expect(plan.kind).toBe('skip');
    if (plan.kind !== 'skip') return;
    expect(plan.warning).toBe(INVALID_WARNING);
    expect(await readFile(settingsFile(dir), 'utf8')).toBe(text);
  });
});
