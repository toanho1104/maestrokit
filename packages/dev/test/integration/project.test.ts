import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { readProject, readPubspec } from '@maestrokit/core/project.js';
import { git, gitCommitAll, gitExcludePath, gitInit } from '../helpers/git.js';
import {
  DART_PUBSPEC, FLUTTER_APP_PUBSPEC, INVALID_PUBSPEC_HINT, INVALID_PUBSPEC_MESSAGE, INVALID_YAML_PUBSPEC, LIST_PUBSPEC,
} from '../helpers/pubspec.js';
import { copyFixture, makeTempDir, removeDir } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

const isCode = (code: string) => (e: unknown) => e instanceof MaestroError && e.code === code;

let savedCeiling: string | undefined;
beforeAll(() => {
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
  // keep git from finding a repository above the temp dirs
  process.env.GIT_CEILING_DIRECTORIES = realpathSync(os.tmpdir());
});
afterAll(() => {
  if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
  else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
});

describe('readProject (BR2, BR8)', () => {
  let root: string;
  beforeEach(async () => {
    root = await makeTempDir();
  });
  afterEach(async () => {
    await removeDir(root);
  });

  it('AC4: no package.json → manifest null', async () => {
    await copyFixture('no-manifest', root);
    await gitInit(root);
    expect((await readProject(root, maestrokit.name)).manifest).toBeNull();
  });

  it('AC5: outside git → git null', async () => {
    await copyFixture('bare', root);
    const project = await readProject(root, maestrokit.name);
    expect(project.git).toBeNull();
    expect(project.manifest?.dependencies).toMatchObject({ 'react-native': '0.81.0' });
  });

  it('AC4/AC5: no package.json and no git → both null, no error', async () => {
    await copyFixture('no-manifest', root);
    expect(await readProject(root, maestrokit.name)).toEqual({ manifest: null, git: null });
  });

  it('AC1: package.json with a UTF-8 BOM parses', async () => {
    await gitInit(root);
    await writeFile(path.join(root, 'package.json'), `\uFEFF${JSON.stringify({ dependencies: { 'react-native': '0.81.0' } })}`);
    expect((await readProject(root, maestrokit.name)).manifest?.dependencies).toEqual({ 'react-native': '0.81.0' });
  });

  it.each([
    ['truncated JSON', '{ "dependencies": '],
    ['a JSON array', '[]'],
    ['a JSON string', '"x"'],
  ])('package.json that is %s → INVALID_MANIFEST', async (_label, text) => {
    await writeFile(path.join(root, 'package.json'), text);
    await expect(readProject(root, maestrokit.name)).rejects.toSatisfy(isCode('INVALID_MANIFEST'));
  });

  it('AC10: at the repo root → excludePath is the file git reads (info/exclude)', async () => {
    await copyFixture('bare', root);
    await gitInit(root);
    const project = await readProject(root, maestrokit.name);
    expect(project.git?.excludePath).toBe(await gitExcludePath(root));
  });

  it('AC10: in a subfolder of a repo (monorepo) → the same repo exclude file', async () => {
    const sub = path.join(root, 'apps', 'mobile');
    await copyFixture('bare', sub);
    await gitInit(root);
    expect((await readProject(sub, maestrokit.name)).git?.excludePath).toBe(await gitExcludePath(sub));
  });

  it('AC10: in a linked worktree → the exclude path git uses there', async () => {
    const main = path.join(root, 'main');
    await copyFixture('bare', main);
    await gitInit(main);
    await gitCommitAll(main);
    const wt = path.join(root, 'wt');
    await git(main, ['worktree', 'add', '-q', '-b', 'wt', wt]);
    expect((await readProject(wt, maestrokit.name)).git?.excludePath).toBe(await gitExcludePath(wt));
  });
});

// Flutter init (BR1, BR5, BR6)
describe('readPubspec (BR1, BR6)', () => {
  let root: string;
  beforeEach(async () => {
    root = await makeTempDir();
  });
  afterEach(async () => {
    await removeDir(root);
  });

  it('AC5: no pubspec.yaml → null', async () => {
    await copyFixture('no-manifest', root);
    expect(await readPubspec(root, maestrokit.name)).toBeNull();
  });

  it('AC1: a Flutter app pubspec → name and dependencies.flutter.sdk read', async () => {
    await writeFile(path.join(root, 'pubspec.yaml'), FLUTTER_APP_PUBSPEC);
    const pubspec = await readPubspec(root, maestrokit.name);
    expect(pubspec?.name).toBe('my_app');
    expect(pubspec?.dependencies?.flutter).toEqual({ sdk: 'flutter' });
    expect(pubspec?.flutter).toEqual({ 'uses-material-design': true });
  });

  it('AC1: CRLF line endings and a UTF-8 BOM parse the same', async () => {
    await writeFile(path.join(root, 'pubspec.yaml'), `\uFEFF${FLUTTER_APP_PUBSPEC.replace(/\n/g, '\r\n')}`);
    expect((await readPubspec(root, maestrokit.name))?.dependencies?.flutter).toEqual({ sdk: 'flutter' });
  });

  it('AC3: a pure Dart pubspec parses (no error)', async () => {
    await writeFile(path.join(root, 'pubspec.yaml'), DART_PUBSPEC);
    expect((await readPubspec(root, maestrokit.name))?.dependencies).toEqual({ path: '^1.9.0' });
  });

  it.each([
    ['empty', ''],
    ['only a comment', '# nothing yet\n'],
  ])('an %s pubspec.yaml → {} (treated as pure Dart)', async (_label, text) => {
    await writeFile(path.join(root, 'pubspec.yaml'), text);
    expect(await readPubspec(root, maestrokit.name)).toEqual({});
  });

  it.each([
    ['not valid YAML', INVALID_YAML_PUBSPEC],
    ['a YAML list', LIST_PUBSPEC],
    ['a YAML scalar', 'just a string\n'],
  ])('AC6: pubspec.yaml that is %s → INVALID_MANIFEST with the BR6 message and hint', async (_label, text) => {
    await writeFile(path.join(root, 'pubspec.yaml'), text);
    const error: unknown = await readPubspec(root, maestrokit.name).then(
      () => new Error('expected readPubspec to reject'),
      (e: unknown) => e,
    );
    expect(error).toSatisfy(isCode('INVALID_MANIFEST'));
    expect((error as MaestroError).message).toBe(INVALID_PUBSPEC_MESSAGE);
    expect((error as MaestroError).hint).toBe(INVALID_PUBSPEC_HINT);
  });

  it('readProject keeps its { manifest, git } shape when a pubspec is present', async () => {
    await writeFile(path.join(root, 'pubspec.yaml'), FLUTTER_APP_PUBSPEC);
    expect(await readProject(root, maestrokit.name)).toEqual({ manifest: null, git: null });
  });
});
