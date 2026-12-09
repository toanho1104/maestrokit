import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { detectProject, type ManifestFact, type ProjectFacts } from '@maestrokit/core/detect.js';
import { MaestroError } from '@maestrokit/core/errors.js';
import {
  FLUTTER_APP_FILES, FLUTTER_PLUGIN_FILES, IGNORED_FILES, makeMixedRepo, makeRepo, VENDORED_FILES,
  type DetectRepo,
} from '../helpers/detect-repo.js';
import { removeDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// detect: facts of the project (BR1–BR3; AC1–AC3).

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
async function track(repo: Promise<DetectRepo>): Promise<DetectRepo> {
  const r = await repo;
  cleanup.push(r.root);
  return r;
}

const langs = (facts: ProjectFacts): { name: string; files: number; share: number }[] =>
  facts.languages.map((l) => ({ name: l.name, files: l.files, share: Math.round(l.share) }));
const manifest = (facts: ProjectFacts, p: string): ManifestFact | undefined => facts.manifests.find((m) => m.path === p);

describe('detectProject — git (AC1, BR1)', () => {
  it('AC1: a folder without git → NOT_A_GIT_REPO telling to run git init', async () => {
    const r = await track(makeRepo({ 'a.ts': 'export {};\n' }, { git: false }));
    const error: unknown = await detectProject(r.dir, maestrokit.name).then(
      () => new Error('expected detectProject to reject'),
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MaestroError);
    expect(error).toMatchObject({ code: 'NOT_A_GIT_REPO', exitCode: 1 });
    expect(String((error as Error).message)).toContain('git init');
  });
});

describe('detectProject — languages (AC2, BR1, BR2)', () => {
  it('AC2: 6 .ts, 3 .go, 1 .py → TypeScript 60, Go 30, Python 10 with their top folders, largest first', async () => {
    const r = await track(makeMixedRepo());
    const facts = await detectProject(r.dir, maestrokit.name);
    expect(langs(facts)).toEqual([
      { name: 'TypeScript', files: 6, share: 60 },
      { name: 'Go', files: 3, share: 30 },
      { name: 'Python', files: 1, share: 10 },
    ]);
    expect(facts.languages.map((l) => l.folders)).toEqual([
      ['mobile/src', 'mobile/app'],
      ['backend/internal', 'backend/cmd'],
      ['scripts/tools'],
    ]);
  });

  it('AC2: files ignored by .gitignore are not counted', async () => {
    const r = await track(makeRepo({ ...IGNORED_FILES, '.gitignore': 'secret/\n', 'src/a/one.go': 'package a\n' }));
    expect(langs(await detectProject(r.dir, maestrokit.name))).toEqual([{ name: 'Go', files: 1, share: 100 }]);
  });

  it('AC2: vendored and generated paths (vendor/, node_modules/, Pods/, build/, dist/, *.g.dart, *.freezed.dart, *.min.js, *.pb.go) are not counted', async () => {
    const r = await track(makeRepo({ ...VENDORED_FILES, 'src/a/one.py': 'print(1)\n' }));
    expect(langs(await detectProject(r.dir, maestrokit.name))).toEqual([{ name: 'Python', files: 1, share: 100 }]);
  });

  it('AC2: untracked files that are not ignored are counted', async () => {
    const r = await track(makeRepo({ 'src/a/one.go': 'package a\n' }, { untracked: { 'src/b/two.go': 'package b\n', 'src/b/three.py': 'x = 1\n' } }));
    expect(langs(await detectProject(r.dir, maestrokit.name))).toEqual([
      { name: 'Go', files: 2, share: 67 },
      { name: 'Python', files: 1, share: 33 },
    ]);
  });

  it('AC2: run in a subfolder → only the files of that project folder', async () => {
    const r = await track(makeMixedRepo());
    const facts = await detectProject(path.join(r.dir, 'mobile'), maestrokit.name);
    expect(langs(facts)).toEqual([{ name: 'TypeScript', files: 6, share: 100 }]);
  });

  it('AC2: a git repo with no files → no languages, no manifests', async () => {
    const r = await track(makeRepo({}));
    const facts = await detectProject(r.dir, maestrokit.name);
    expect(facts.languages).toEqual([]);
    expect(facts.manifests).toEqual([]);
  });
});

describe('detectProject — manifests (AC3, BR3)', () => {
  it('AC3: mobile/package.json and backend/go.mod listed with their paths; package.json dependency names (deps + devDeps)', async () => {
    const r = await track(makeMixedRepo());
    const facts = await detectProject(r.dir, maestrokit.name);
    expect(facts.manifests.map((m) => m.path).sort()).toEqual(['backend/go.mod', 'mobile/package.json']);
    const pkg = manifest(facts, 'mobile/package.json');
    expect(pkg?.kind).toBe('package.json');
    expect([...(pkg?.dependencies ?? [])].sort()).toEqual(['expo', 'jest', 'react-native']);
    expect(manifest(facts, 'backend/go.mod')?.kind).toBe('go.mod');
  });

  it('AC3: a Flutter app pubspec.yaml → dependency names (deps + dev_deps), Flutter SDK flagged, not a plugin', async () => {
    const r = await track(makeRepo(FLUTTER_APP_FILES));
    const pub = manifest(await detectProject(r.dir, maestrokit.name), 'pubspec.yaml');
    expect(pub?.kind).toBe('pubspec.yaml');
    expect(pub?.dependencies).toEqual(expect.arrayContaining(['cupertino_icons', 'flutter_lints']));
    expect(pub?.flutterSdk).toBe(true);
    expect(pub?.plugin ?? false).toBe(false);
  });

  it('AC3: a Flutter plugin pubspec.yaml → plugin flagged', async () => {
    const r = await track(makeRepo(FLUTTER_PLUGIN_FILES));
    const pub = manifest(await detectProject(r.dir, maestrokit.name), 'pubspec.yaml');
    expect(pub?.flutterSdk).toBe(true);
    expect(pub?.plugin).toBe(true);
  });

  it('AC3: every manifest kind of BR3 is found anywhere in the repo', async () => {
    const files: Record<string, string> = {
      'py/pyproject.toml': '[project]\nname = "x"\n',
      'py2/requirements.txt': 'requests\n',
      'rs/Cargo.toml': '[package]\nname = "x"\n',
      'php/composer.json': '{}\n',
      'rb/Gemfile': 'source "https://rubygems.org"\n',
      'jv/pom.xml': '<project/>\n',
      'android/build.gradle': '// gradle\n',
      'android/app/build.gradle.kts': '// gradle kts\n',
      'cs/App.csproj': '<Project/>\n',
      'ios/Package.swift': '// swift-tools-version:5.9\n',
      'web/package.json': '{"name":"web"}\n',
      'svc/go.mod': 'module x\n',
      'app/pubspec.yaml': 'name: app\n',
    };
    const r = await track(makeRepo(files));
    const found = (await detectProject(r.dir, maestrokit.name)).manifests.map((m) => m.path).sort();
    expect(found).toEqual(Object.keys(files).sort());
  });

  it('AC3: manifests under vendored paths (node_modules/) are not listed', async () => {
    const r = await track(makeRepo({ 'package.json': '{"name":"root"}\n', 'node_modules/react/package.json': '{"name":"react"}\n' }));
    expect((await detectProject(r.dir, maestrokit.name)).manifests.map((m) => m.path)).toEqual(['package.json']);
  });
});
