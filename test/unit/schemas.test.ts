import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { splitFrontmatter } from '../../src/core/frontmatter.js';
import { ConfigSchema, DEFAULT_CONFIG } from '../../src/core/schemas/config.js';
import { ProjectManifestSchema } from '../../src/core/schemas/manifest.js';
import { InstallRecordSchema } from '../../src/core/schemas/record.js';
import { SkillFrontmatterSchema } from '../../src/core/schemas/skill.js';
import { StackProfileSchema } from '../../src/core/schemas/stack.js';
import { REPO_ROOT } from '../helpers/temp.js';

const role = { name: 'test-design', description: 'd', kind: 'role', tier: 1, version: '1.0.0' };
const lib = {
  name: 'zustand', description: 'd', kind: 'lib', tier: 3, version: '1.0.0',
  ecosystem: 'npm', libraries: ['zustand'], version_range: '>=4 <6',
};

describe('SkillFrontmatterSchema', () => {
  it('TC-SC1: accepts a role skill and a library skill, keeping unknown keys (looseObject)', () => {
    expect(SkillFrontmatterSchema.safeParse(role).success).toBe(true);
    const parsed = SkillFrontmatterSchema.safeParse({ ...lib, inspired_by: ['x'], extra: 1 });
    expect(parsed.success).toBe(true);
  });

  it.each([
    ['missing version', { ...role, version: undefined }],
    ['non-semver version 1.0', { ...role, version: '1.0' }],
    ['upper-case name', { ...role, name: 'Test-Design' }],
    ['unknown kind', { ...role, kind: 'plugin' }],
    ['tier 4', { ...role, tier: 4 }],
    ['lib without version_range', { ...lib, version_range: undefined }],
    ['lib without libraries', { ...lib, libraries: undefined }],
    ['lib without ecosystem', { ...lib, ecosystem: undefined }],
    ['invalid version_range', { ...lib, version_range: 'not a range' }],
  ])('TC-SC2: rejects %s', (_label, value) => {
    expect(SkillFrontmatterSchema.safeParse(value).success).toBe(false);
  });
});

describe('schemas against the real product content (moved from src/core/schemas/schemas.test.ts)', () => {
  it('every SKILL.md under agents/, shared/ and tech/ passes SkillFrontmatterSchema', async () => {
    const failures: string[] = [];
    let count = 0;
    for (const top of ['agents', 'shared', 'tech']) {
      const entries = await readdir(path.join(REPO_ROOT, top), { recursive: true });
      for (const rel of entries.filter((e) => path.basename(e) === 'SKILL.md')) {
        count += 1;
        const fm = splitFrontmatter(await readFile(path.join(REPO_ROOT, top, rel), 'utf8'));
        if (!SkillFrontmatterSchema.safeParse(fm?.data).success) failures.push(`${top}/${rel}`);
      }
    }
    expect(failures).toEqual([]);
    expect(count).toBeGreaterThan(0);
  });

  it('the react-native stack.yaml parses, keeps expo before bare and fills default skill lists', async () => {
    const raw: unknown = parse(
      await readFile(path.join(REPO_ROOT, 'tech', 'frameworks', 'react-native', 'stack.yaml'), 'utf8'),
    );
    const profile = StackProfileSchema.parse(raw);
    expect(Object.keys(profile.variants)).toEqual(['expo', 'bare']);
    expect(profile.variants.bare?.detect).toEqual({ otherwise: true });
    expect(profile.variants.bare?.extra_core_skills).toEqual([]);
  });
});

describe('StackProfileSchema', () => {
  const base = {
    id: 'x',
    detect: { manifest: 'package.json', dependency: 'x' },
    core_skills: [],
    library_ecosystem: 'npm',
  };
  it('rejects a variant detect that is neither a dependency nor otherwise: true', () => {
    expect(
      StackProfileSchema.safeParse({ ...base, variants: { a: { detect: { file: 'ios/Podfile' } } } }).success,
    ).toBe(false);
    expect(StackProfileSchema.safeParse({ ...base, variants: { a: { detect: { otherwise: false } } } }).success).toBe(
      false,
    );
  });
});

describe('ProjectManifestSchema', () => {
  it('keeps other package.json keys and rejects non-string dependency specs', () => {
    expect(ProjectManifestSchema.parse({ name: 'app', dependencies: { a: '^1' } })).toMatchObject({ name: 'app' });
    expect(ProjectManifestSchema.safeParse({ dependencies: { a: 1 } }).success).toBe(false);
  });
});

describe('ConfigSchema (BR5)', () => {
  it('AC6: accepts the starter config { keepSpecs: 0, language: auto }', () => {
    expect(ConfigSchema.safeParse({ keepSpecs: 0, language: 'auto' }).success).toBe(true);
  });

  it('AC6: accepts an explicit language code', () => {
    expect(ConfigSchema.safeParse({ keepSpecs: 3, language: 'vi' }).success).toBe(true);
  });

  it.each([
    ['negative keepSpecs', { keepSpecs: -1, language: 'auto' }],
    ['fractional keepSpecs', { keepSpecs: 1.5, language: 'auto' }],
    ['missing language', { keepSpecs: 0 }],
  ])('AC6: rejects %s', (_label, value) => {
    expect(ConfigSchema.safeParse(value).success).toBe(false);
  });
});

describe('ConfigSchema testerModel (p26 BR1)', () => {
  it('AC1: DEFAULT_CONFIG is { keepSpecs: 0, language: auto, testerModel: inherit }', () => {
    expect(DEFAULT_CONFIG).toEqual({ keepSpecs: 0, language: 'auto', testerModel: 'inherit' });
  });

  it('AC1: accepts the new starter config with testerModel inherit', () => {
    expect(ConfigSchema.safeParse({ keepSpecs: 0, language: 'auto', testerModel: 'inherit' }).success).toBe(true);
  });

  it.each(['sonnet', 'opus', 'haiku', 'fable', 'claude-sonnet-4-5'])('AC1: accepts testerModel %s', (model) => {
    expect(ConfigSchema.safeParse({ keepSpecs: 0, language: 'auto', testerModel: model }).success).toBe(true);
  });

  it('AC1: accepts an existing config.yml without testerModel', () => {
    expect(ConfigSchema.safeParse(parse('keepSpecs: 3\nlanguage: vi\n')).success).toBe(true);
  });

  it.each([
    ['an empty testerModel', { keepSpecs: 0, language: 'auto', testerModel: '' }],
    ['a non-string testerModel', { keepSpecs: 0, language: 'auto', testerModel: 4 }],
  ])('AC1: rejects %s', (_label, value) => {
    expect(ConfigSchema.safeParse(value).success).toBe(false);
  });
});

describe('InstallRecordSchema (BR5)', () => {
  const record = {
    recordVersion: 1,
    packageVersion: '0.0.0',
    installedAt: '2026-11-30T10:00:00.000Z',
    stack: { id: 'react-native', variant: 'bare' },
    files: [{ path: '.claude/commands/mk-feat.md', sha256: 'a'.repeat(64) }],
    excludeEntries: ['.maestrokit/'],
  };

  it('AC6: accepts a record with a stack and exclude entries', () => {
    expect(InstallRecordSchema.safeParse(record).success).toBe(true);
  });

  it('AC3/AC5: accepts stack null (no stack) and excludeEntries null (no git)', () => {
    expect(InstallRecordSchema.safeParse({ ...record, stack: null, excludeEntries: null }).success).toBe(true);
  });

  it.each([
    ['recordVersion 2', { ...record, recordVersion: 2 }],
    ['files as plain strings (old record)', { ...record, files: ['.claude/commands/mk-feat.md'] }],
    ['a file entry without sha256', { ...record, files: [{ path: 'x' }] }],
    ['a missing installedAt', { ...record, installedAt: undefined }],
  ])('AC6: rejects %s', (_label, value) => {
    expect(InstallRecordSchema.safeParse(value).success).toBe(false);
  });
});

// init allowlist AC5 (BR5): optional `settings` record, strict.
describe('InstallRecordSchema settings (AC5, BR5)', () => {
  const record = {
    recordVersion: 1,
    packageVersion: '0.0.0',
    installedAt: '2026-11-30T10:00:00.000Z',
    stack: null,
    files: [],
    excludeEntries: null,
  };
  const settings = { path: '.claude/settings.local.json', created: true, added: ['Bash(git status:*)'] };

  it('AC5: accepts settings { path, created, added }', () => {
    expect(InstallRecordSchema.safeParse({ ...record, settings }).success).toBe(true);
  });

  it('AC5: accepts settings null (skipped) and a record without settings (older installs)', () => {
    expect(InstallRecordSchema.safeParse({ ...record, settings: null }).success).toBe(true);
    expect(InstallRecordSchema.safeParse(record).success).toBe(true);
  });

  it('AC5: parsing keeps the settings value', () => {
    expect(InstallRecordSchema.parse({ ...record, settings })).toMatchObject({ settings });
  });

  it.each([
    ['an extra key', { ...settings, extra: 1 }],
    ['created as a string', { ...settings, created: 'yes' }],
    ['added as a string', { ...settings, added: 'Bash(git status:*)' }],
    ['a missing path', { created: true, added: [] }],
  ])('AC5: rejects settings with %s', (_label, value) => {
    expect(InstallRecordSchema.safeParse({ ...record, settings: value }).success).toBe(false);
  });
});
