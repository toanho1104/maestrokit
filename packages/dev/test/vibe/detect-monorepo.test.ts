import { realpathSync } from 'node:fs';
import os from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { makeRepo, type DetectRepo } from '../helpers/detect-repo.js';
import { removeDir } from '../helpers/temp.js';
import { HAS_VIBE, runDev, runVibe, type Run } from './helpers.js';

// `detect` in a user monorepo (Turborepo / pnpm workspaces): nested manifests are read in both editions (AC1–AC5).
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const MONOREPO: Readonly<Record<string, string>> = {
  'package.json': json({ name: 'mono', private: true, devDependencies: { turbo: '^2.0.0' } }),
  'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n  - 'packages/*'\n",
  'apps/web/package.json': json({ name: 'web', private: true, dependencies: { next: '16.5.1', react: '19.0.0' } }),
  'apps/web/app/page.tsx': 'export default function Page() { return null; }\n',
  'apps/api/package.json': json({ name: 'api', private: true, dependencies: { express: '^4.19.0' } }),
  'apps/api/src/index.ts': 'export const api = 1;\n',
  'packages/ui/package.json': json({ name: 'ui', private: true }),
  'packages/ui/src/index.ts': 'export const ui = 1;\n',
};
const MOBILE: Readonly<Record<string, string>> = {
  'apps/mobile/package.json': json({ name: 'mobile', private: true, dependencies: { expo: '~52.0.0', 'react-native': '0.76.0' } }),
};
const NODE_MODULES: Readonly<Record<string, string>> = {
  '.gitignore': 'node_modules\n',
  'node_modules/x/package.json': json({ name: 'x', dependencies: { flutter: '1.0.0', 'react-native': '0.76.0' } }),
};
const MOBILE_FLUTTER_SKILLS = ['rn-core', 'rn-testing', 'expo-core', 'eas', 'expo-upgrade', 'flutter-core'];

interface DetectJson {
  manifests: { path: string }[];
  suggestions: { skill: string; reason: string }[];
  uncovered: unknown[];
}
type Runner = (args: readonly string[], cwd: string, env?: Record<string, string>) => Promise<Run>;

async function detect(run: Runner, committed: Readonly<Record<string, string>>, untracked?: Readonly<Record<string, string>>): Promise<DetectJson> {
  const r0: DetectRepo = await makeRepo(committed, untracked ? { untracked } : {});
  cleanup.push(r0.root);
  const r = await run(['detect', '--json'], r0.dir, { GIT_CEILING_DIRECTORIES: realpathSync(os.tmpdir()) });
  expect(r.exitCode, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as DetectJson;
}
const names = (j: DetectJson): string[] => j.suggestions.map((s) => s.skill);

function suite(label: string, run: Runner): void {
  it(`AC1 (${label}): nextjs-core from apps/web/package.json, plus ts-core`, async () => {
    const j = await detect(run, MONOREPO);
    expect(j.suggestions.find((s) => s.skill === 'nextjs-core')?.reason).toContain('apps/web/package.json');
    expect(names(j)).toContain('ts-core');
  });

  it(`AC2 (${label}): no React Native, Expo or Flutter skill, nothing uncovered`, async () => {
    const j = await detect(run, MONOREPO);
    for (const other of MOBILE_FLUTTER_SKILLS) expect(names(j), other).not.toContain(other);
    expect(j.uncovered).toEqual([]);
  });

  it(`AC3 (${label}): an uncommitted apps/mobile adds expo-core and rn-core, nextjs-core stays`, async () => {
    const j = await detect(run, MONOREPO, MOBILE);
    for (const skill of ['expo-core', 'rn-core']) {
      expect(j.suggestions.find((s) => s.skill === skill)?.reason, skill).toContain('apps/mobile/package.json');
    }
    expect(names(j)).toContain('nextjs-core');
  });

  it(`AC4 (${label}): an ignored node_modules is not read`, async () => {
    const j = await detect(run, MONOREPO, NODE_MODULES);
    expect(j.manifests.map((m) => m.path).filter((p) => p.startsWith('node_modules/'))).toEqual([]);
    for (const other of ['flutter-core', 'rn-core', 'rn-testing']) expect(names(j), other).not.toContain(other);
  });
}

describe('detect in a monorepo (dev CLI)', () => suite('dev', runDev));
describe.skipIf(!HAS_VIBE)('detect in a monorepo (vibe CLI)', () => suite('vibe', runVibe));
