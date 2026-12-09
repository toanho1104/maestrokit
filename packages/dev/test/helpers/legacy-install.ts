import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stringify } from 'yaml';
import { installedSkillText } from '@maestrokit/core/skill-frontmatter.js';
import { sourceSkill } from './content.js';
import { listTree, REPO_ROOT, sha256Hex } from './temp.js';
import { initWith, readRecord, type RecordJson } from './update.js';

/** Stack profiles as older installs copied them to `.maestrokit/stack.yaml` (the package no longer ships them). */
export const LEGACY_DIR = path.join(REPO_ROOT, 'fixtures', 'legacy');
export const LEGACY_RN_PROFILE = path.join(LEGACY_DIR, 'react-native-stack.yaml');
export const LEGACY_FLUTTER_PROFILE = path.join(LEGACY_DIR, 'flutter-stack.yaml');
export const LEGACY_DART_PROFILE = path.join(LEGACY_DIR, 'dart-stack.yaml');

/** Stack skills an install with the React Native profile (bare) held. */
export const LEGACY_RN_BARE_SKILLS = ['rn-core', 'rn-testing', 'ts-core'] as const;
/** config.yml `commands:` that install seeded from the RN profile (bare, no lockfile). */
export const LEGACY_RN_COMMANDS = { typecheck: 'npx tsc --noEmit', test: 'npx jest', test_related: 'npx jest --findRelatedTests {files}' };

type LegacyRecord = RecordJson & { recordVersion: number; skills?: string[] };

/**
 * Turns `projectDir` (a git RN bare project) into an install made by an older maestrokit with a stack profile:
 * init (version `oldVersion`), then the stack skills under `.claude/skills/<name>/` listed in the record files
 * (not in record `skills`), `.maestrokit/stack.yaml`, config.yml with the seeded `commands:` and record
 * `stack: { react-native, bare }` — what `init` wrote before stack detection left it.
 */
export async function makeLegacyRnInstall(projectDir: string, oldVersion = '0.0.9'): Promise<void> {
  await initWith(projectDir, { version: oldVersion });
  const record = (await readRecord(projectDir)) as LegacyRecord;
  const legacyPath = (p: string): boolean => p === '.maestrokit/config.yml' || p === '.maestrokit/stack.yaml' || p.startsWith('.claude/skills/');
  const files = record.files.filter((f) => !legacyPath(f.path));
  for (const name of LEGACY_RN_BARE_SKILLS) {
    const skill = await sourceSkill(name);
    const src = path.join(REPO_ROOT, ...skill.dir.split('/'));
    const dest = path.join(projectDir, '.claude', 'skills', name);
    await cp(src, dest, { recursive: true });
    for (const rel of await listTree(src)) {
      const target = path.join(dest, ...rel.split('/'));
      if (rel === 'SKILL.md') await writeFile(target, installedSkillText(await readFile(target, 'utf8'), `${skill.dir}/SKILL.md`));
      files.push({ path: `.claude/skills/${name}/${rel}`, sha256: sha256Hex(await readFile(target)) });
    }
  }
  const stackText = await readFile(LEGACY_RN_PROFILE);
  await writeFile(path.join(projectDir, '.maestrokit', 'stack.yaml'), stackText);
  files.push({ path: '.maestrokit/stack.yaml', sha256: sha256Hex(stackText) });
  const config = stringify({ keepSpecs: 0, language: 'auto', testerModel: 'inherit', commands: LEGACY_RN_COMMANDS });
  await writeFile(path.join(projectDir, '.maestrokit', 'config.yml'), config);
  files.push({ path: '.maestrokit/config.yml', sha256: sha256Hex(config) });
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const next: LegacyRecord = { ...record, stack: { id: 'react-native', variant: 'bare' }, files };
  delete next.skills;
  await writeFile(path.join(projectDir, '.maestrokit', 'install.json'), `${JSON.stringify(next, null, 2)}\n`);
}
