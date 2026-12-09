// /mk-learn (AC4, BR4): `topImported(map, n)` — the most-imported files of the code map, 0 tokens.
import { describe, expect, it } from 'vitest';
import { topImported, type CodeMap, type MapEntry } from '@maestrokit/core/code-map.js';

type Exp = MapEntry['exports'][number];
type Imp = MapEntry['imports'][number];

const value = (name: string): Exp => ({ name, kind: 'value' });
const from = (resolved: string | null, ...names: string[]): Imp => ({ specifier: resolved ?? 'pkg', names, resolved });
const file = (path: string, exports: Exp[], imports: Imp[] = []): MapEntry => ({ path, sha: 'abc123', exports, imports });
const map = (...files: MapEntry[]): CodeMap => ({ version: 2, reader: 'regex', files });

describe('topImported (AC4, BR4)', () => {
  it('AC4: importer counts sorted by count desc then path asc, exports in map order', () => {
    const m = map(
      file('src/zeta.ts', [value('z')]),
      file('src/a.ts', [value('z'), value('a')]),
      file('src/b.ts', [value('b')]),
      file('src/alpha.ts', [value('al')]),
      file('src/x.ts', [], [from('src/b.ts', 'b'), from('src/a.ts', 'z'), from('src/zeta.ts', 'z')]),
      file('src/y.ts', [], [from('src/b.ts', 'b'), from('src/a.ts', 'a'), from('src/alpha.ts', 'al')]),
      file('src/w.ts', [], [from('src/b.ts', 'b')]),
    );
    expect(topImported(m, 20)).toEqual([
      { file: 'src/b.ts', importers: 3, exports: ['b'] },
      { file: 'src/a.ts', importers: 2, exports: ['z', 'a'] },
      { file: 'src/alpha.ts', importers: 1, exports: ['al'] },
      { file: 'src/zeta.ts', importers: 1, exports: ['z'] },
    ]);
  });

  it('AC4: one importer counts once per file; unimported files, package imports and an empty map give nothing', () => {
    const m = map(
      file('src/lonely.ts', [value('l')]),
      file('src/a.ts', [value('a'), value('b')]),
      file('src/x.ts', [], [from(null, 'default'), from('src/a.ts', 'a'), from('src/a.ts', 'b')]),
    );
    expect(topImported(m, 20)).toEqual([{ file: 'src/a.ts', importers: 1, exports: ['a', 'b'] }]);
    expect(topImported(map(), 20)).toEqual([]);
  });

  it('AC4: returns only the first n', () => {
    const m = map(
      file('src/a.ts', [value('a')]),
      file('src/b.ts', [value('b')]),
      file('src/c.ts', [value('c')]),
      file('src/x.ts', [], [from('src/a.ts', 'a'), from('src/b.ts', 'b'), from('src/c.ts', 'c')]),
      file('src/y.ts', [], [from('src/a.ts', 'a'), from('src/b.ts', 'b')]),
      file('src/z.ts', [], [from('src/a.ts', 'a')]),
    );
    expect(topImported(m, 2).map((t) => t.file)).toEqual(['src/a.ts', 'src/b.ts']);
  });
});
