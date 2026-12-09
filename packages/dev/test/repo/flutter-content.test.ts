// Flutter content (BR1–BR8) — content checks by file + keywords, never whole sentences.
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execa } from 'execa';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commonChoices, planStructureItem, sourceSkills } from '../helpers/content.js';
import { FLUTTER_APP_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { installedSkillMdMismatches } from '../helpers/skill-md.js';
import { initIn, setupProject } from '../helpers/project.js';
import { addSkills } from '../helpers/update.js';
import { fileAt } from '../helpers/repo-root.js';
import { exists, hasRepoFile, removeDir, REPO_ROOT } from '../helpers/temp.js';

const DART_CORE = 'tech/languages/dart/dart-core/SKILL.md';
const FLUTTER_CORE = 'tech/frameworks/flutter/flutter-core/SKILL.md';
const FLUTTER_TESTING = 'tech/frameworks/flutter/flutter-testing/SKILL.md';
const MK_PLAN = 'shared/mk-plan/SKILL.md';
const MK_RULES = 'rules/mk-rules.md'; // moved from shared/mk-rules/SKILL.md (install rules BR1)
const STRUCTURE_FLUTTER = 'shared/mk-plan/references/structure-flutter.md';
const STRUCTURE_EXPO = 'shared/mk-plan/references/structure-expo.md';
const MK_TESTER = 'agents/tester/mk-tester.md';
const MK_FEAT_FAST = 'commands/mk-feat-fast.md';
const THIRD_PARTY = 'THIRD_PARTY.md';
const README = 'README.md';
const OVERVIEW = 'docs/overview.md';
/** docs/ is private-repo only: overview assertions are skipped in the public copy. */
const NO_OVERVIEW = !hasRepoFile(OVERVIEW);

const read = async (rel: string): Promise<string> =>
  (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

/** Table lines (starting with `|`), separator lines removed; first entry is the header. */
function tableLines(text: string): string[] {
  return text.split('\n').filter((l) => l.trim().startsWith('|')).filter((l) => !/^\|[\s:|-]+\|?$/.test(l.trim()));
}
const tableRows = (text: string): string[] => tableLines(text).slice(1);

const version = (text: string): string | undefined => /^version:\s*(\S+)\s*$/m.exec(text)?.[1];
const semver = (v: string | undefined): [number, number, number] => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '');
  if (!m) throw new Error(`not a semver version: ${String(v)}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};
const greater = (a: [number, number, number], b: [number, number, number]): boolean =>
  a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];

/** Distinct rule IDs like `DC-01` found in bold rule bullets. */
const ruleIds = (text: string, prefix: string): string[] =>
  [...new Set([...text.matchAll(new RegExp(`\\*\\*${prefix}-\\d{2}\\b`, 'g'))].map((m) => m[0]))];

describe('dart-core (BR1)', () => {
  it('AC1: dart-core is version >= 1.0.0', async () => {
    expect(semver(version(await read(DART_CORE)))[0]).toBeGreaterThanOrEqual(1);
  });

  it('AC1: dart-core starts with project first and has at least 8 DC rules', async () => {
    const text = await read(DART_CORE);
    expect(text).toMatch(/project first/i);
    expect(ruleIds(text, 'DC').length).toBeGreaterThanOrEqual(8);
  });

  it.each([
    ['null safety', /null safety/i],
    ['types', /dynamic/],
    ['async', /Future/],
    ['mounted', /mounted/],
    ['immutability', /immutab/i],
    ['copyWith', /copyWith/],
    ['naming', /UpperCamelCase|lowerCamelCase/],
    ['imports', /\bimport/i],
    ['errors', /exception|catch/i],
    ['analyzer', /analyzer|flutter analyze|dart analyze/i],
  ])('AC1: dart-core covers %s', async (_topic, re) => {
    expect(section(await read(DART_CORE), 'Rules')).toMatch(re);
  });

  it('AC1: dart-core has a `## Quick checks` section', async () => {
    expect(section(await read(DART_CORE), 'Quick checks')).toMatch(/^- /m);
  });
});

describe('flutter-core (BR1)', () => {
  it('AC1: flutter-core is version >= 1.0.0', async () => {
    expect(semver(version(await read(FLUTTER_CORE)))[0]).toBeGreaterThanOrEqual(1);
  });

  it('AC1: flutter-core starts with project first and has at least 10 FC rules', async () => {
    const text = await read(FLUTTER_CORE);
    expect(text).toMatch(/project first/i);
    expect(ruleIds(text, 'FC').length).toBeGreaterThanOrEqual(10);
  });

  it.each([
    ['widgets', /widget/i],
    ['const', /`const`/],
    ['no work in build', /`build`/],
    ['theme', /Theme/],
    ['dispose', /dispose/],
    ['keys', /\bKey|`key`/],
    ['lists', /ListView\.builder/],
    ['screen states', /loading/i],
    ['screen states (empty/error)', /empty|error/i],
    ['secure storage', /secure storage|flutter_secure_storage/i],
    ['accessibility', /Semantics/],
    ['platform / safe area', /SafeArea|safe area/i],
    ['no build/store commands', /flutter build/],
  ])('AC1: flutter-core covers %s', async (_topic, re) => {
    expect(section(await read(FLUTTER_CORE), 'Rules')).toMatch(re);
  });

  it('AC1: flutter-core has a `## Quick checks` section', async () => {
    expect(section(await read(FLUTTER_CORE), 'Quick checks')).toMatch(/^- /m);
  });
});

// Common choices live in references/common-choices.md of each core skill (moved there from the skill).
describe('flutter-core Common choices (BR2)', () => {
  const choices = (): Promise<string> => commonChoices('tech/frameworks/flutter/flutter-core');
  const row = async (problem: RegExp): Promise<string> => {
    const found = tableRows(await choices()).find((r) => problem.test(r.split('|')[1] ?? ''));
    if (found === undefined) throw new Error(`no Common choices row for ${String(problem)}`);
    return found;
  };

  it('AC2: the table has the same columns as rn-core', async () => {
    const rnHeader = tableLines(await commonChoices('tech/frameworks/react-native/rn-core'))[0];
    expect(tableLines(await choices())[0]).toBe(rnHeader);
  });

  it('AC2: state → flutter_riverpod, reusing flutter_bloc / provider when installed', async () => {
    const r = await row(/state/i);
    expect(r).toContain('flutter_riverpod');
    expect(r).toContain('flutter_bloc');
    expect(r).toMatch(/`provider`/);
  });

  it('AC2: forms → built-in Form + validators (reactive_forms for many rules)', async () => {
    const r = await row(/form/i);
    expect(r).toMatch(/`Form`/);
    expect(r).toMatch(/validat/i);
    expect(r).toContain('reactive_forms');
  });

  it('AC2: API → dio (http when installed)', async () => {
    const r = await row(/api|server data/i);
    expect(r).toContain('dio');
    expect(r).toMatch(/`http`/);
  });

  it('AC2: local storage → shared_preferences', async () => {
    expect(await row(/storage/i)).toContain('shared_preferences');
  });

  it('AC2: secrets → flutter_secure_storage', async () => {
    expect(await row(/secret/i)).toContain('flutter_secure_storage');
  });

  it('AC2: navigation → go_router', async () => {
    expect(await row(/navigation/i)).toContain('go_router');
  });

  it('AC2: the choices are tied to mk-plan (§Library choices, or flutter-core says they are for mk-plan)', async () => {
    const tied = (await choices()).includes('Library choices') || /common-choices\.md[^\n]*mk-plan|mk-plan[^\n]*common-choices\.md/.test(await read(FLUTTER_CORE));
    expect(tied).toBe(true);
  });
});

describe('flutter-testing (BR3)', () => {
  it('AC3: flutter-testing is version >= 1.0.0', async () => {
    expect(semver(version(await read(FLUTTER_TESTING)))[0]).toBeGreaterThanOrEqual(1);
  });

  it.each([
    ['flutter_test', /flutter_test/],
    ['pumpWidget', /pumpWidget/],
    ['pumpAndSettle', /pumpAndSettle/],
    ['finders', /find\.\w+/],
    ['provider overrides / fakes', /override/i],
    ['golden tests only when the project has them', /golden/i],
    ['mocktail when installed', /mocktail/],
  ])('AC3: flutter-testing names %s', async (_topic, re) => {
    expect(await read(FLUTTER_TESTING)).toMatch(re);
  });

  it('AC3: tests are named after the AC and traced back to it', async () => {
    const text = await read(FLUTTER_TESTING);
    expect(text).toMatch(/AC\d/);
    expect(text).toMatch(/traceab/i);
  });

  it('AC1: flutter-testing has a `## Quick checks` section', async () => {
    expect(section(await read(FLUTTER_TESTING), 'Quick checks')).toMatch(/^- /m);
  });
});

describe('mk-plan Flutter branches (BR4)', () => {
  // Changed in stack-free core (AC7, BR6): the library check names the project's manifest(s), not pubspec.yaml / package.json.
  it('AC4: library check reads the manifest dependencies / dev dependencies', async () => {
    const step = section(await read(MK_PLAN), 'Library choices');
    expect(step).toMatch(/project's manifest/i);
    expect(step).toMatch(/dev dependencies/i);
  });

  // Removed for git-required init (stack profiles removed): "install command `flutter pub add` … in mk-plan or the Flutter profile" — the profile is
  // deleted; the install command comes from config.yml `commands.install`.

  // Changed in stack-free core (AC7, BR6): neutral wording — the installed package's types or source for the locked version.
  it('AC4: library APIs come from the installed package for the locked version', async () => {
    const text = await read(MK_PLAN);
    expect(text).toMatch(/installed package's types or source/i);
    expect(text).toMatch(/locked version/i);
  });

  it('AC4: structure count covers `lib test` and the Flutter template', async () => {
    const step = await planStructureItem();
    expect(step).toContain('lib test');
    expect(step).toContain('structure-flutter.md');
  });

  // Changed in stack-free core (AC7, BR6): mk-plan's check is neutral; flutter_test / jest stay in the profiles' test_detect.
  // Changed for git-required init (stack profiles removed): the profiles are deleted, so only the mk-plan part is checked.
  it('AC4: test setup check is neutral in mk-plan', async () => {
    const step = section(await read(MK_PLAN), 'Test setup');
    expect(step).toMatch(/`test` command in `\.maestrokit\/config\.yml`/);
    expect(step).toMatch(/test framework in the manifest/i);
  });

  it('AC4: references/structure-flutter.md exists', async () => {
    expect(await exists(path.join(REPO_ROOT, ...STRUCTURE_FLUTTER.split('/')))).toBe(true);
  });

  it('AC4: structure-flutter.md has a table with the same columns as the RN templates', async () => {
    const expoHeader = tableLines(await read(STRUCTURE_EXPO))[0];
    const lines = tableLines(await read(STRUCTURE_FLUTTER));
    expect(lines[0]).toBe(expoHeader);
    expect(lines.length).toBeGreaterThanOrEqual(6);
  });

  it('AC4: structure-flutter.md is feature-first (presentation, application, data, domain), lib/core/, tests mirror lib/', async () => {
    const text = await read(STRUCTURE_FLUTTER);
    expect(text).toContain('lib/features/');
    for (const layer of ['presentation', 'application', 'data', 'domain']) expect(text, layer).toContain(layer);
    expect(text).toContain('lib/core/');
    expect(text).toMatch(/`test\//);
    expect(text).toContain('_test.dart');
  });
});

describe('mk-rules R1 / R6 (BR5)', () => {
  const ruleLine = async (id: string): Promise<string> => {
    const line = (await read(MK_RULES)).split('\n').find((l) => l.includes(`**${id} `));
    if (line === undefined) throw new Error(`no ${id} line`);
    return line;
  };

  it('AC5: R6 forbids `flutter build` and `flutter pub publish`', async () => {
    const r6 = await ruleLine('R6');
    expect(r6).toContain('flutter build');
    expect(r6).toContain('flutter pub publish');
  });

  it('AC5: R6 forbids store uploads / signing', async () => {
    const r6 = await ruleLine('R6');
    expect(r6).toMatch(/store/i);
    expect(r6).toMatch(/upload/i);
    expect(r6).toMatch(/sign/i);
  });

  // Changed in stack-free core (AC7, BR6): R1 covers every ecosystem with one neutral source.
  it('AC5: R1 library API source is the installed package for the locked version, or its docs', async () => {
    const line = await ruleLine('R1');
    expect(line).toMatch(/installed package's types or source/i);
    expect(line).toMatch(/locked version/i);
    expect(line).toMatch(/docs/i);
  });
});

describe('tester and fast flows name the stack testing skill (BR6)', () => {
  // Changed in stack-free core (AC7, BR6): the testing skill is named by pattern, not per stack.
  it.each([[MK_TESTER], [MK_FEAT_FAST]])('AC6: %s names the testing skill by its `*-testing` pattern', async (rel) => {
    expect(await read(rel)).toContain('*-testing');
  });
});

describe('sources, language, versions (BR7)', () => {
  /** "Used in" column (last) of every THIRD_PARTY.md row. */
  const usedIn = async (): Promise<string[]> =>
    tableRows(await read(THIRD_PARTY)).map((r) => r.split('|').filter((c) => c.trim() !== '').at(-1) ?? '');

  it('AC7: every shipped skill with `inspired_by` is named in a THIRD_PARTY.md row', async () => {
    const cols = await usedIn();
    const missing = (await sourceSkills())
      .filter((s) => /^inspired_by:/m.test(s.frontmatter))
      .map((s) => s.name)
      .filter((name) => !cols.some((c) => new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`).test(c)));
    expect(missing).toEqual([]);
  });

  it('AC7: THIRD_PARTY.md has the Dart and Flutter documentation sources (dart.dev, docs.flutter.dev)', async () => {
    const text = await read(THIRD_PARTY);
    expect(text).toContain('dart.dev');
    expect(text).toContain('docs.flutter.dev');
  });

  // Vietnamese-only letters and tone-marked vowels (everything that ships is English).
  const VIETNAMESE = /[àáâãèéêìíòóôõùúýÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝĂăĐđĨĩŨũƠơƯưẠ-ỹ]/u;
  it.each([
    [DART_CORE], [FLUTTER_CORE], [FLUTTER_TESTING], [MK_PLAN], [MK_RULES], [MK_TESTER], [MK_FEAT_FAST], [THIRD_PARTY], [README], ...(NO_OVERVIEW ? [] : [[OVERVIEW]]),
  ])('AC7: no Vietnamese text in %s', async (rel) => {
    const hits = (await read(rel)).split('\n').filter((l) => VIETNAMESE.test(l));
    expect(hits).toEqual([]);
  });

  it('AC7: no Vietnamese text in structure-flutter.md', async () => {
    const text = (await exists(path.join(REPO_ROOT, ...STRUCTURE_FLUTTER.split('/')))) ? await read(STRUCTURE_FLUTTER) : null;
    expect(text).not.toBeNull();
    expect((text ?? '').split('\n').filter((l) => VIETNAMESE.test(l))).toEqual([]);
  });

  // versions at base cb42e45: mk-plan 1.2.0 (mk-rules dropped by install rules: a rule file has no version)
  it.each([
    [MK_PLAN, '1.2.0'],
  ])('AC7: changed skill %s is bumped above %s', async (rel, before) => {
    expect(greater(semver(version(await read(rel))), semver(before))).toBe(true);
  });

  it('AC7: npm run check:skills passes', async () => {
    const r = await execa(process.execPath, ['--import', 'tsx', 'scripts/check-skill-versions.ts'], { cwd: REPO_ROOT, reject: false, env: { NO_COLOR: '1', CI: '1' } });
    expect(r.exitCode, r.stderr || r.stdout).toBe(0);
  });
});

describe('README and overview (BR8)', () => {
  it.each([[README], ...(NO_OVERVIEW ? [] : [[OVERVIEW]])])('AC8: %s names Flutter as supported and pubspec.yaml', async (rel) => {
    const text = await read(rel);
    expect(text).toMatch(/Flutter/);
    expect(text).toContain('pubspec.yaml');
  });

  it('AC8: README status line names Flutter', async () => {
    const status = (await read(README)).split('\n').find((l) => l.startsWith('**Status:**'));
    expect(status).toBeDefined();
    expect(status).toMatch(/Flutter/);
  });

  it.skipIf(NO_OVERVIEW)('AC8: overview MVP line names Flutter and Flutter is no longer listed as a later framework', async () => {
    const text = await read(OVERVIEW);
    const mvp = text.split('\n').find((l) => l.includes('MVP:'));
    expect(mvp).toMatch(/Flutter/);
    const later = text.split('\n').find((l) => l.startsWith('- Later:'));
    expect(later ?? '').not.toMatch(/Flutter/);
  });

  it.skipIf(NO_OVERVIEW)('AC8: overview stack skills row lists dart-core, flutter-core, flutter-testing', async () => {
    const text = await read(OVERVIEW);
    for (const n of ['dart-core', 'flutter-core', 'flutter-testing']) expect(text, n).toContain(n);
  });

  it.skipIf(NO_OVERVIEW)('AC8: overview stack detection line covers pubspec.yaml', async () => {
    const line = (await read(OVERVIEW)).split('\n').find((l) => l.startsWith('- Stack detection'));
    expect(line).toBeDefined();
    expect(line).toContain('pubspec.yaml');
  });
});

describe('init + skills add install the new Flutter content (AC9)', () => {
  let savedCeiling: string | undefined;
  beforeAll(() => {
    savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
    process.env.GIT_CEILING_DIRECTORIES = realpathSync(os.tmpdir());
  });
  afterAll(() => {
    if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
    else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
  });
  const cleanup: string[] = [];
  afterEach(async () => {
    for (const dir of cleanup.splice(0)) await removeDir(dir);
  });
  const flutterApp = async (): Promise<string> => {
    const s = await setupProject('no-manifest', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC, 'lib/main.dart': MAIN_DART } });
    cleanup.push(s.root);
    await initIn(s.projectDir);
    // Changed for git-required init (BR2): init installs no Flutter skill; they are added as the learn step / `skills add` do.
    await addSkills(s.projectDir, ['dart-core', 'flutter-core', 'flutter-testing']);
    return s.projectDir;
  };
  const installed = (dir: string, ...parts: string[]): Promise<string> =>
    readFile(path.join(dir, '.claude', 'skills', ...parts), 'utf8').then((t) => t.replace(/\r\n/g, '\n'));

  it.each([
    ['dart-core', DART_CORE],
    ['flutter-core', FLUTTER_CORE],
    ['flutter-testing', FLUTTER_TESTING],
  ])('AC9: installs %s/SKILL.md as the trimmed form of the source, version >= 1.0.0', async (name, rel) => {
    // Changed for install rules (TEST-DISPUTE D4): installed SKILL.md = five-key frontmatter + source body byte for byte (BR5).
    const dir = await flutterApp();
    const text = await installed(dir, name, 'SKILL.md');
    expect(installedSkillMdMismatches(text, await read(rel))).toEqual([]);
    expect(semver(version(text))[0]).toBeGreaterThanOrEqual(1);
  });

  it('AC9: installs mk-plan with references/structure-flutter.md', async () => {
    const dir = await flutterApp();
    // Changed for step skills out (BR1): mk-plan is a step skill under .maestrokit/steps/.
    const step = await readFile(path.join(dir, '.maestrokit', 'steps', 'mk-plan', 'references', 'structure-flutter.md'), 'utf8');
    expect(step.replace(/\r\n/g, '\n')).toBe(await read(STRUCTURE_FLUTTER));
  });
});
