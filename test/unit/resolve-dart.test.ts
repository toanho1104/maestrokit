import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveImport, type ResolveContext } from '../../src/core/code/resolve.js';
import { makeTempDir, removeDir, writeText } from '../helpers/temp.js';

// spec 2026-12-01-dart-reader · BR5 / AC3 (resolution), BR7 / AC7 (no package name), plan P5.
let root = '';
let projectDir = '';
const FILES = ['lib/main.dart', 'lib/x.dart', 'lib/src/a.dart', 'lib/src/b.dart', 'lib/src/counter/counter_page.dart', 'test/widget_test.dart'];
beforeAll(async () => {
  root = await makeTempDir('mk-resolve-dart-');
  projectDir = path.join(root, 'project');
  for (const f of FILES) await writeText(path.join(projectDir, ...f.split('/')), 'class X {}\n');
  // a real file just outside the project: `../` past the root must still give null
  await writeText(path.join(root, 'outside.dart'), 'class Outside {}\n');
});
afterAll(async () => {
  if (root !== '') await removeDir(root);
});

const ctx = (dartPackage?: string | null): ResolveContext =>
  dartPackage === undefined ? { projectDir, paths: {}, baseUrl: '.' } : { projectDir, paths: {}, baseUrl: '.', dartPackage };

describe('resolveImport — Dart (BR5, AC3)', () => {
  it('AC3: package:my_app/src/a.dart → lib/src/a.dart', () => {
    expect(resolveImport('lib/main.dart', 'package:my_app/src/a.dart', ctx('my_app'))).toBe('lib/src/a.dart');
  });

  it('AC3: package:my_app/… from a test file → lib/…', () => {
    expect(resolveImport('test/widget_test.dart', 'package:my_app/src/counter/counter_page.dart', ctx('my_app'))).toBe('lib/src/counter/counter_page.dart');
  });

  it('AC3 (BR5): package:my_app/… naming a file that does not exist → null', () => {
    expect(resolveImport('lib/main.dart', 'package:my_app/src/missing.dart', ctx('my_app'))).toBeNull();
  });

  it('AC3: package:flutter/material.dart → null', () => {
    expect(resolveImport('lib/main.dart', 'package:flutter/material.dart', ctx('my_app'))).toBeNull();
  });

  it('AC3 (BR5): a package whose name only starts with the app name → null', () => {
    expect(resolveImport('lib/main.dart', 'package:my_app_extra/src/a.dart', ctx('my_app'))).toBeNull();
  });

  it('AC3: dart:async → null', () => {
    expect(resolveImport('lib/main.dart', 'dart:async', ctx('my_app'))).toBeNull();
  });

  it('AC3: ../x.dart from lib/src/b.dart → lib/x.dart', () => {
    expect(resolveImport('lib/src/b.dart', '../x.dart', ctx('my_app'))).toBe('lib/x.dart');
  });

  it('AC3 (BR5): a bare relative URI a.dart → next to the importer', () => {
    expect(resolveImport('lib/src/b.dart', 'a.dart', ctx('my_app'))).toBe('lib/src/a.dart');
  });

  it('AC3 (BR5): src/a.dart from lib/main.dart → lib/src/a.dart', () => {
    expect(resolveImport('lib/main.dart', 'src/a.dart', ctx('my_app'))).toBe('lib/src/a.dart');
  });

  it('AC3 (BR5): ./a.dart (explicit dot) → next to the importer', () => {
    expect(resolveImport('lib/src/b.dart', './a.dart', ctx('my_app'))).toBe('lib/src/a.dart');
  });

  it('AC3: a relative URI that leaves the project → null (even when a file exists there)', () => {
    expect(resolveImport('lib/src/b.dart', '../../../outside.dart', ctx('my_app'))).toBeNull();
  });

  it('AC3 (BR5): a relative URI to a missing file → null', () => {
    expect(resolveImport('lib/src/b.dart', 'nope.dart', ctx('my_app'))).toBeNull();
  });
});

describe('resolveImport — Dart without a package name (BR7, AC7)', () => {
  it('AC7: dartPackage null → package URIs of the app resolve to null', () => {
    expect(resolveImport('lib/main.dart', 'package:my_app/src/a.dart', ctx(null))).toBeNull();
  });

  it('AC7: no dartPackage at all → package URIs resolve to null', () => {
    expect(resolveImport('lib/main.dart', 'package:my_app/src/a.dart', ctx())).toBeNull();
  });

  it('AC7: relative URIs still resolve without a package name', () => {
    expect(resolveImport('lib/src/b.dart', '../x.dart', ctx(null))).toBe('lib/x.dart');
  });
});
