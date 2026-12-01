import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { execa } from 'execa';
import { glob } from 'tinyglobby';
import semver from 'semver';
import { describe, expect, it } from 'vitest';
import { StackProfileSchema } from '../../src/core/schemas/stack.js';
import { sourceSkills } from '../helpers/content.js';
import { FLUTTER_CORE_SKILLS } from '../helpers/pubspec.js';
import { REPO_ROOT } from '../helpers/temp.js';

const read = (rel: string): Promise<string> => readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');

// TC31a/b and TC34a–f checked facts of the old content; removed with it (spec 2026-11-30-mk-feat, gate ① Q1).
describe('stack profile', () => {
  it('TC34g (N2, D211): stack.yaml bare variant is "otherwise", listed after expo (first match wins)', async () => {
    const profile = parse(await read('tech/frameworks/react-native/stack.yaml')) as { variants: Record<string, { detect: unknown }> };
    expect(Object.keys(profile.variants)).toEqual(['expo', 'bare']);
    expect(profile.variants.bare?.detect).toEqual({ otherwise: true });
  });
});

// Vietnamese-only letters and tone-marked vowels (D235: everything that ships is English).
const VIETNAMESE = /[àáâãèéêìíòóôõùúýÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝĂăĐđĨĩŨũƠơƯưẠ-ỹ]/u;

describe('shipped CLI text (D235, D236)', () => {
  it('AC7: no Vietnamese text anywhere in src/', async () => {
    const { glob } = await import('tinyglobby');
    const files = await glob('src/**/*.ts', { cwd: REPO_ROOT });
    expect(files.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const rel of files) {
      (await read(rel)).split(/\r?\n/).forEach((line, i) => {
        if (VIETNAMESE.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });
});

// spec 2026-12-01-flutter-init (BR2, BR8)
interface RawFlutterProfile {
  id?: unknown;
  detect?: unknown;
  variants?: Record<string, unknown>;
  commands?: Record<string, unknown>;
  source_globs?: unknown;
  library_ecosystem?: unknown;
  core_skills?: unknown;
}

describe('Flutter stack profile (BR2)', () => {
  const FLUTTER = 'tech/frameworks/flutter/stack.yaml';
  const raw = async (): Promise<RawFlutterProfile> => parse(await read(FLUTTER)) as RawFlutterProfile;

  it('AC2: tech/frameworks/flutter/stack.yaml parses with the stack schema', async () => {
    const result = StackProfileSchema.safeParse(await raw());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  // Changed in spec 2026-12-01-dart-plugin-basic (P6): variants plugin (first) and app.
  it('AC1: id flutter, detected from pubspec.yaml with sdk flutter, variants "plugin" then "app"', async () => {
    const p = await raw();
    expect(p.id).toBe('flutter');
    expect(p.detect).toEqual({ manifest: 'pubspec.yaml', sdk: 'flutter' });
    expect(Object.keys(p.variants ?? {})).toEqual(['plugin', 'app']);
  });

  it('AC1/AC2 (BR2, P6): plugin detects flutter_plugin and adds no skill; app is "otherwise" and adds flutter-core', async () => {
    const v = ((await raw()).variants ?? {}) as Record<string, { detect?: unknown; extra_core_skills?: unknown }>;
    expect(v.plugin?.detect).toEqual({ flutter_plugin: true });
    expect(v.plugin?.extra_core_skills ?? []).toEqual([]);
    expect(v.app?.detect).toEqual({ otherwise: true });
    expect(v.app?.extra_core_skills).toEqual(['flutter-core']);
  });

  it('AC2: commands lint, test_all, test_related, install, format as BR2', async () => {
    const c = (await raw()).commands ?? {};
    expect(c.lint).toBe('flutter analyze');
    expect(c.test_all).toBe('flutter test');
    expect(c.test_related).toBe('flutter test {files}');
    expect(c.install).toBe('flutter pub add {pkg}');
    expect(Object.values(c)).toContain('dart format {files}');
  });

  // Changed in spec 2026-12-01-dart-plugin-basic (BR2): core_skills dart-core, flutter-testing; flutter-core moved to the app variant.
  it('AC1: source_globs, library_ecosystem pub and core skills dart-core, flutter-testing', async () => {
    const p = await raw();
    expect(p.source_globs).toEqual(['lib/**/*.dart', 'test/**/*.dart']);
    expect(p.library_ecosystem).toBe('pub');
    expect(p.core_skills).toEqual(['dart-core', 'flutter-testing']);
  });

  it('AC2: the react-native profile still parses with the changed schema (package.json detect)', async () => {
    const result = StackProfileSchema.safeParse(parse(await read('tech/frameworks/react-native/stack.yaml')));
    expect(result.success).toBe(true);
    expect(result.data?.detect).toEqual({ manifest: 'package.json', dependency: 'react-native' });
  });
});

// spec 2026-12-01-dart-plugin-basic (BR3)
interface RawDartProfile extends RawFlutterProfile {
  language?: unknown;
  allow_commands?: unknown;
  test_detect?: unknown;
}

describe('Dart stack profile (BR3)', () => {
  const DART = 'tech/languages/dart/stack.yaml';
  const raw = async (): Promise<RawDartProfile> => parse(await read(DART)) as RawDartProfile;

  it('AC3: tech/languages/dart/stack.yaml parses with the stack schema', async () => {
    const result = StackProfileSchema.safeParse(await raw());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it('AC3: id dart, language dart, detected from pubspec.yaml with sdk dart, one variant "package"', async () => {
    const p = await raw();
    expect(p.id).toBe('dart');
    expect(p.language).toBe('dart');
    expect(p.detect).toEqual({ manifest: 'pubspec.yaml', sdk: 'dart' });
    expect(Object.keys(p.variants ?? {})).toEqual(['package']);
  });

  it('AC3: core_skills dart-core only, library_ecosystem pub', async () => {
    const p = await raw();
    expect(p.core_skills).toEqual(['dart-core']);
    expect(p.library_ecosystem).toBe('pub');
  });

  it('AC7: commands lint dart analyze (covers typecheck), test_all, test_related, format, install', async () => {
    const c = (await raw()).commands ?? {};
    expect(c.lint).toBe('dart analyze');
    expect(c.typecheck_covered_by).toBe('lint');
    expect(c.test_all).toBe('dart test');
    expect(c.test_related).toBe('dart test {files}');
    expect(c.format).toBe('dart format {files}');
    expect(c.install).toBe('dart pub add {pkg}');
  });

  it('AC4: allow_commands dart analyze, dart test, dart format', async () => {
    expect((await raw()).allow_commands).toEqual(['dart analyze', 'dart test', 'dart format']);
  });

  it('AC8: source_globs lib/, test/, bin/', async () => {
    expect((await raw()).source_globs).toEqual(['lib/**/*.dart', 'test/**/*.dart', 'bin/**/*.dart']);
  });

  it('AC9: test_detect = `test` in pubspec dev_dependencies', async () => {
    expect((await raw()).test_detect).toEqual({ any_of: ['pubspec.yaml#dev_dependencies.test'] });
  });
});

describe('every profile skill ships (BR8)', () => {
  interface RawVariant { extra_core_skills?: string[]; task_skills?: string[] }
  interface RawProfile { core_skills?: string[]; variants?: Record<string, RawVariant> }

  it('AC8: each core_skills / extra_core_skills / task_skills name of every shipped profile is a skill with a semver version', async () => {
    // Changed in spec 2026-12-01-dart-plugin-basic (P2): language profiles too.
    const files = (await glob(['tech/frameworks/*/stack.yaml', 'tech/languages/*/stack.yaml'], { cwd: REPO_ROOT })).sort();
    expect(files).toContain('tech/frameworks/flutter/stack.yaml');
    expect(files).toContain('tech/languages/dart/stack.yaml');
    const byName = new Map((await sourceSkills()).map((s) => [s.name, s]));
    const problems: string[] = [];
    for (const file of files) {
      const p = parse(await read(file)) as RawProfile;
      const names = [
        ...(p.core_skills ?? []),
        ...Object.values(p.variants ?? {}).flatMap((v) => [...(v.extra_core_skills ?? []), ...(v.task_skills ?? [])]),
      ];
      for (const name of names) {
        const skill = byName.get(name);
        if (!skill) problems.push(`${file}: no skill ${name}`);
        else if (semver.valid(skill.version ?? '') === null) problems.push(`${file}: ${name} version ${String(skill.version)}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it.each(FLUTTER_CORE_SKILLS.map((n) => [n]))('AC8: %s is a core skill (kind core, tier 2)', async (name) => {
    const skill = (await sourceSkills()).find((s) => s.name === name);
    expect(skill, name).toBeDefined();
    expect(skill?.kind).toBe('core');
    expect(skill?.frontmatter).toMatch(/^tier:\s*2\s*$/m);
  });

  it('AC8: npm run check:skills passes', async () => {
    const r = await execa(process.execPath, ['--import', 'tsx', 'scripts/check-skill-versions.ts'], {
      cwd: REPO_ROOT,
      reject: false,
      env: { NO_COLOR: '1', CI: '1' },
    });
    expect(r.exitCode, r.stderr || r.stdout).toBe(0);
  });
});
