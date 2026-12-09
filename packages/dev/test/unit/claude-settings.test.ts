import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { alwaysAllow, allowRules, planSettings } from '@maestrokit/core/claude-settings.js';
import { exists, makeTempDir, removeDir, writeText } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// init allowlist — safe-command allowlist (BR1–BR4)

const ALWAYS = [
  'Bash(npx maestrokit:*)',
  'Bash(git status:*)',
  'Bash(git diff:*)',
  'Bash(git log:*)',
  'Bash(git show:*)',
  'Bash(git ls-files:*)',
  // Changed for fix flow-allow-rules (AC1): the read-only commands the flows name
  'Bash(git hash-object:*)',
  'Bash(git rev-parse:*)',
  'Bash(tail:*)',
  'Bash(grep:*)',
];
const RN = ['npx tsc', 'npx jest', 'npx eslint', 'npm test', 'npm run test', 'npm run typecheck', 'npm run lint'].map(
  (p) => `Bash(${p}:*)`,
);
const FLUTTER = ['flutter analyze', 'flutter test', 'dart format'].map((p) => `Bash(${p}:*)`);
const DART = ['dart analyze', 'dart test', 'dart format'].map((p) => `Bash(${p}:*)`);
const INVALID_WARNING = '.claude/settings.local.json is not valid — no command rules added';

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
    expect([...alwaysAllow(maestrokit.name)]).toEqual(ALWAYS);
  });
});

// Changed in stack-free core (BR3, AC5): rules come from config.yml commands and package.json scripts, not the profile.
const sortedAfterAlways = (rules: readonly string[]): string[] => [...rules.slice(ALWAYS.length)].sort();
const SCRIPTS = ['typecheck', 'lint', 'test'];
/** The commands init seeds for each shipped profile. */
const RN_BARE_COMMANDS = { typecheck: 'npx tsc --noEmit', test: 'npx jest', test_related: 'npx jest --findRelatedTests {files}', install: 'npm install {pkg}', install_dev: 'npm install -D {pkg}' };
const FLUTTER_COMMANDS = {
  lint: 'flutter analyze',
  typecheck: { skip: 'covered by lint' },
  test: 'flutter test',
  test_related: 'flutter test {files}',
  format: 'dart format {files}',
  install: 'flutter pub add {pkg}',
  install_dev: 'flutter pub add --dev {pkg}',
};
const DART_COMMANDS = { lint: 'dart analyze', typecheck: { skip: 'covered by lint' }, test: 'dart test', test_related: 'dart test {files}', format: 'dart format {files}', install: 'dart pub add {pkg}' };

describe('allowRules (BR2; stack-free core BR3)', () => {
  it('AC1: RN with typecheck/lint/test scripts (npm) → always first, then the RN rules', () => {
    const rules = allowRules(RN_BARE_COMMANDS, SCRIPTS, 'npm', maestrokit.name);
    expect(rules.slice(0, ALWAYS.length)).toEqual(ALWAYS);
    expect(sortedAfterAlways(rules)).toEqual(
      ['npx tsc', 'npx jest', 'npm test', 'npm run test', 'npm run typecheck', 'npm run lint'].map((p) => `Bash(${p}:*)`).sort(),
    );
  });

  it('AC1: pnpm scripts → `pnpm run <name>`, no `npm test`', () => {
    expect(sortedAfterAlways(allowRules({}, SCRIPTS, 'pnpm', maestrokit.name))).toEqual(['Bash(pnpm run lint:*)', 'Bash(pnpm run test:*)', 'Bash(pnpm run typecheck:*)']);
  });

  it('AC2: Flutter commands → always + Flutter rules; install never', () => {
    const rules = allowRules(FLUTTER_COMMANDS, [], 'npm', maestrokit.name);
    expect(rules.slice(0, ALWAYS.length)).toEqual(ALWAYS);
    expect(sortedAfterAlways(rules)).toEqual([...FLUTTER].sort());
  });

  // Dart package / Flutter plugin support AC4 (BR3)
  it('AC4: Dart commands → always + dart analyze, dart test, dart format', () => {
    expect(sortedAfterAlways(allowRules(DART_COMMANDS, [], 'npm', maestrokit.name))).toEqual([...DART].sort());
  });

  it('AC2: no commands, no scripts → only the always rules', () => {
    expect(allowRules({}, [], 'npm', maestrokit.name)).toEqual(ALWAYS);
  });

  it('AC2: duplicates across always and the commands are dropped, first position kept', () => {
    expect(allowRules({ lint: 'git diff', test: 'npx x', test_related: 'npx x {files}' }, [], 'npm', maestrokit.name)).toEqual([...ALWAYS, 'Bash(npx x:*)']);
  });
});

// Removed for git-required init (stack profiles removed): StackProfileSchema allow_commands — stack profiles are deleted.

describe('planSettings (BR3, BR4)', () => {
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
