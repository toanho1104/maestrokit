// `topImported(map, n)` ignores test files: never listed (AC1), their imports never count (AC2), app counts unchanged (AC3).
import { describe, expect, it } from 'vitest';
import { topImported, type CodeMap, type MapEntry } from '@maestrokit/core/code-map.js';

type Exp = MapEntry['exports'][number];
type Imp = MapEntry['imports'][number];

const value = (name: string): Exp => ({ name, kind: 'value' });
const from = (resolved: string, ...names: string[]): Imp => ({ specifier: resolved, names, resolved });
const file = (path: string, exports: Exp[], imports: Imp[] = []): MapEntry => ({ path, sha: 'abc123', exports, imports });
const map = (...files: MapEntry[]): CodeMap => ({ version: 2, reader: 'regex', files });

describe('topImported skips test files', () => {
  it.each([
    ['a folder segment `test`', ['test/helpers.ts']],
    ['folder segments `tests` and `__tests__`', ['tests/setup.ts', 'src/features/__tests__/fake.ts']],
    ['folder segments `integration_test` and `test_driver`', ['integration_test/robot.dart', 'test_driver/app.dart']],
    ['a folder segment `e2e`', ['e2e/pages/login.ts']],
    ['a `*.test.*` file name', ['src/lib/api.test.ts']],
    ['a `*.spec.*` file name', ['src/components/button.spec.tsx']],
    ['a `*_test.dart` file name', ['lib/widgets/card_test.dart']],
  ])('AC1: a file with %s is never listed, even when app code imports it', (_label, testPaths) => {
    const m = map(
      ...testPaths.map((p) => file(p, [value('t')])),
      file('src/app.ts', [], testPaths.map((p) => from(p, 't'))),
    );
    expect(topImported(m, 20)).toEqual([]);
  });

  it('AC1+AC2: the reported project lists only src/a.ts with its 1 app importer', () => {
    const m = map(
      file('src/a.ts', [value('a')]),
      file('src/b.ts', [value('b')], [from('src/a.ts', 'a')]),
      file('test/helpers.ts', [value('h')]),
      ...['x', 'y', 'z'].map((n) => file(`test/${n}.test.ts`, [], [from('test/helpers.ts', 'h'), from('src/a.ts', 'a')])),
    );
    expect(topImported(m, 5)).toEqual([{ file: 'src/a.ts', importers: 1, exports: ['a'] }]);
  });

  it('AC2: an app file imported only by test files is not listed', () => {
    const m = map(
      file('src/only-tested.ts', [value('o')]),
      file('src/only-tested.spec.ts', [], [from('src/only-tested.ts', 'o')]),
      file('test/unit/only.test.ts', [], [from('src/only-tested.ts', 'o')]),
    );
    expect(topImported(m, 20)).toEqual([]);
  });

  it.each([
    ['src/features/__tests__/a.ts'],
    ['src/a.test.tsx'],
    ['e2e/flow.ts'],
    ['test/widget_test.dart'],
  ])('AC2: an import from test file %s does not count', (testPath) => {
    const m = map(
      file('src/a.ts', [value('a')]),
      file('src/b.ts', [], [from('src/a.ts', 'a')]),
      file(testPath, [], [from('src/a.ts', 'a')]),
    );
    expect(topImported(m, 20)).toEqual([{ file: 'src/a.ts', importers: 1, exports: ['a'] }]);
  });

  it('AC3: order (count desc, path asc), n limit and exports come from app importers only', () => {
    const m = map(
      file('src/a.ts', [value('a2'), value('a1')]),
      file('src/b.ts', [value('b')]),
      file('src/c.ts', [value('c')]),
      file('src/x.ts', [], [from('src/b.ts', 'b'), from('src/a.ts', 'a1'), from('src/c.ts', 'c')]),
      file('src/y.ts', [], [from('src/b.ts', 'b')]),
      ...['p', 'q', 'r'].map((n) => file(`test/${n}.test.ts`, [], [from('src/a.ts', 'a1'), from('src/c.ts', 'c')])),
    );
    expect(topImported(m, 20)).toEqual([
      { file: 'src/b.ts', importers: 2, exports: ['b'] },
      { file: 'src/a.ts', importers: 1, exports: ['a2', 'a1'] },
      { file: 'src/c.ts', importers: 1, exports: ['c'] },
    ]);
    expect(topImported(m, 2).map((t) => t.file)).toEqual(['src/b.ts', 'src/a.ts']);
  });

  it('AC3: names that only contain "test" (src/latest/…, src/testing-utils.ts, contest.ts) are app files', () => {
    const m = map(
      file('src/latest/feed.ts', [value('feed')]),
      file('src/testing-utils.ts', [value('tu')], [from('src/latest/feed.ts', 'feed')]),
      file('contest.ts', [], [from('src/latest/feed.ts', 'feed'), from('src/testing-utils.ts', 'tu')]),
    );
    expect(topImported(m, 20)).toEqual([
      { file: 'src/latest/feed.ts', importers: 2, exports: ['feed'] },
      { file: 'src/testing-utils.ts', importers: 1, exports: ['tu'] },
    ]);
  });
});
