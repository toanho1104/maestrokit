import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadReader } from '../../src/core/code/reader.js';
import { makeTempDir, removeDir, REPO_ROOT } from '../helpers/temp.js';

// AC1: the same source read by the `typescript` reader (this repo's node_modules/typescript)
// and by the `regex` reader (a project without typescript) gives the same facts.
type Reader = Awaited<ReturnType<typeof loadReader>>;
interface Facts {
  exports: { name: string; kind: string; from?: string }[];
  imports: { specifier: string; names: string[] }[];
}

let noTsDir = '';
const readers: Record<'typescript' | 'regex', Reader | undefined> = { typescript: undefined, regex: undefined };
beforeAll(async () => {
  const root = await makeTempDir('mk-reader-');
  noTsDir = path.join(root, 'project');
  await mkdir(noTsDir, { recursive: true });
  await writeFile(path.join(noTsDir, 'package.json'), '{ "name": "no-ts", "private": true }\n');
  readers.typescript = await loadReader(REPO_ROOT);
  readers.regex = await loadReader(noTsDir);
});
afterAll(async () => {
  if (noTsDir !== '') await removeDir(path.dirname(noTsDir));
});

/** Facts without `resolved` (filled by the map, not the reader), in a stable order. */
function normalize(facts: { exports: Facts['exports']; imports: (Facts['imports'][number] & { resolved?: unknown })[] }): Facts {
  const exports = facts.exports
    .map((e) => (e.from === undefined ? { name: e.name, kind: e.kind } : { name: e.name, kind: e.kind, from: e.from }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const imports = facts.imports
    .map((i) => ({ specifier: i.specifier, names: [...i.names].sort() }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { exports, imports };
}
function read(id: 'typescript' | 'regex', file: string, text: string): Facts {
  const reader = readers[id];
  if (reader === undefined) throw new Error(`reader ${id} not loaded`);
  return normalize(reader.read(file, text));
}

interface Case {
  readonly title: string;
  readonly file: string;
  readonly text: string;
  readonly exports: readonly Record<string, string>[];
  /** omitted = not pinned (whether `export … from` also counts as an import is left to the plan); parity still checked */
  readonly imports?: readonly { specifier: string; names: string[] }[];
}

// Imported names are the names on the exporting side (`y` in `{ y as z }`, `default` for a default import),
// because `where` matches importers by the exported name (BR5).
const CASES: readonly Case[] = [
  { title: 'export const', file: 'src/a.ts', text: 'export const a = 1;\n', exports: [{ name: 'a', kind: 'value' }], imports: [] },
  {
    title: 'export function / async function / class / let',
    file: 'src/f.ts',
    text: 'export function f() {\n  return 1;\n}\nexport async function g() {}\nexport class K {}\nexport let n = 1;\n',
    exports: [{ name: 'K', kind: 'value' }, { name: 'f', kind: 'value' }, { name: 'g', kind: 'value' }, { name: 'n', kind: 'value' }],
    imports: [],
  },
  { title: 'export default function', file: 'src/app.tsx', text: 'export default function App() {\n  return null;\n}\n', exports: [{ name: 'default', kind: 'default' }], imports: [] },
  { title: 'export default <expression>', file: 'src/x.ts', text: 'const x = 1;\nexport default x;\n', exports: [{ name: 'default', kind: 'default' }], imports: [] },
  {
    title: 'export { a as b, c }',
    file: 'src/b.ts',
    text: 'const a = 1;\nconst c = 2;\nexport { a as b, c };\n',
    exports: [{ name: 'b', kind: 'value' }, { name: 'c', kind: 'value' }],
    imports: [],
  },
  { title: 'export * from', file: 'src/index.ts', text: "export * from './x';\n", exports: [{ kind: 'reexport', from: './x' }] },
  { title: 'export { y } from', file: 'src/index.ts', text: "export { y } from './y';\n", exports: [{ name: 'y', kind: 'reexport', from: './y' }] },
  { title: 'import x, { y as z }', file: 'src/m.ts', text: "import x, { y as z } from './m2';\nexport const w = [x, z];\n", exports: [{ name: 'w', kind: 'value' }], imports: [{ specifier: './m2', names: ['default', 'y'] }] },
  {
    title: 'multi-line import and side-effect import',
    file: 'src/multi.ts',
    text: "import {\n  a,\n  b as c,\n} from './multi2';\nimport './side';\nexport const d = [a, c];\n",
    exports: [{ name: 'd', kind: 'value' }],
    imports: [{ specifier: './multi2', names: ['a', 'b'] }, { specifier: './side', names: [] }],
  },
  {
    title: 'commented-out import and export are ignored',
    file: 'src/c.ts',
    text: "// import q from './nope';\n/* export const hidden = 1; */\nexport const shown = 1;\n",
    exports: [{ name: 'shown', kind: 'value' }],
    imports: [],
  },
  {
    title: 'type exports',
    file: 'src/t.ts',
    text: 'export type T = string;\nexport interface I {\n  a: string;\n}\n',
    exports: [{ name: 'I', kind: 'type' }, { name: 'T', kind: 'type' }],
    imports: [],
  },
  {
    title: 'tsx with JSX',
    file: 'src/Button.tsx',
    text: "import React from 'react';\n\nexport function Button() {\n  return <a>{'x'}</a>;\n}\n",
    exports: [{ name: 'Button', kind: 'value' }],
    imports: [{ specifier: 'react', names: ['default'] }],
  },
];

// spec 2026-11-30-mvp-cleanup: multi-declarator exports (BR1, AC1) and template literals (BR2, AC2).
const CLEANUP_CASES: readonly Case[] = [
  {
    title: 'AC1: export const a = 1, b = f(1, 2), c = [3, 4];',
    file: 'src/multi-decl.ts',
    text: 'declare function f(x: number, y: number): number;\nexport const a = 1, b = f(1, 2), c = [3, 4];\n',
    exports: [{ name: 'a', kind: 'value' }, { name: 'b', kind: 'value' }, { name: 'c', kind: 'value' }],
    imports: [],
  },
  {
    title: 'AC1: multi-line export const with commas inside () [] {}',
    file: 'src/multi-line.ts',
    text: [
      'declare function g(...xs: unknown[]): number;',
      'export const first = { x: 1, y: [2, 3] },',
      '  second = g(4, { z: 5 }, [6, 7]),',
      '  third = [',
      '    8,',
      '    9,',
      '  ];',
      'export const after = 1;',
      '',
    ].join('\n'),
    exports: [
      { name: 'after', kind: 'value' },
      { name: 'first', kind: 'value' },
      { name: 'second', kind: 'value' },
      { name: 'third', kind: 'value' },
    ],
    imports: [],
  },
  {
    title: 'AC1 (BR1): export let / export var with several declarators',
    file: 'src/let-var.ts',
    text: 'export let l1 = 1, l2 = (3, 4);\nexport var v1 = "a,b", v2 = \'c, d\';\n',
    exports: [{ name: 'l1', kind: 'value' }, { name: 'l2', kind: 'value' }, { name: 'v1', kind: 'value' }, { name: 'v2', kind: 'value' }],
    imports: [],
  },
  {
    title: 'AC1 (BR1): declarators without semicolons, split over lines after `,`',
    file: 'src/no-semi.js',
    text: 'export const p = 1,\n  q = 2\nexport const r = 3\n',
    exports: [{ name: 'p', kind: 'value' }, { name: 'q', kind: 'value' }, { name: 'r', kind: 'value' }],
    imports: [],
  },
  {
    title: 'AC2: a multi-line template literal holding import/export lines yields nothing; real imports around it are found',
    file: 'src/template.ts',
    text: [
      "import { real } from './real';",
      'const doc = `',
      "import x from 'y';",
      "import 'side-effect';",
      'export const fake = 1;',
      "export { hidden } from './hidden';",
      '`;',
      "import other from './other';",
      'export const shown = [doc, real, other];',
      '',
    ].join('\n'),
    exports: [{ name: 'shown', kind: 'value' }],
    imports: [{ specifier: './other', names: ['default'] }, { specifier: './real', names: ['real'] }],
  },
  {
    title: 'AC2: a single-line template literal holding an import yields nothing',
    file: 'src/template-one.ts',
    text: "import a from './a';\nconst s = [\n  `import x from 'y'`,\n];\nexport const t = s;\n",
    exports: [{ name: 't', kind: 'value' }],
    imports: [{ specifier: './a', names: ['default'] }],
  },
  {
    title: 'AC2 (BR2): a template literal with ${} and an apostrophe, then a real import',
    file: 'src/template-expr.ts',
    text: [
      'const n = 1;',
      'const msg = `it\'s ${String(n)}',
      "import fake from 'fake';",
      '`;',
      "import { kept } from './kept';",
      'export default [msg, kept];',
      '',
    ].join('\n'),
    exports: [{ name: 'default', kind: 'default' }],
    imports: [{ specifier: './kept', names: ['kept'] }],
  },
];

describe('loadReader (BR1, plan P1)', () => {
  it('AC1: this repo has typescript → the typescript reader', () => {
    expect(readers.typescript?.id).toBe('typescript');
  });

  it('AC1: a project without typescript → the regex reader', () => {
    expect(readers.regex?.id).toBe('regex');
  });

  it.each(['typescript', 'regex'] as const)('AC1: the %s reader handles .ts .tsx .js .jsx', (id) => {
    const exts = readers[id]?.extensions ?? [];
    for (const ext of ['.ts', '.tsx', '.js', '.jsx']) expect(exts, ext).toContain(ext);
  });
});

describe('code readers give the same facts (BR1, AC1)', () => {
  for (const id of ['typescript', 'regex'] as const) {
    it.each(CASES)(`AC1 [${id}]: $title`, (c) => {
      const facts = read(id, c.file, c.text);
      expect(facts.exports).toHaveLength(c.exports.length);
      for (const e of c.exports) expect(facts.exports).toContainEqual(expect.objectContaining(e));
      if (c.imports !== undefined) expect(facts.imports).toEqual(c.imports);
    });
  }

  it.each(CASES)('AC1: typescript and regex agree on $title', (c) => {
    expect(read('regex', c.file, c.text)).toEqual(read('typescript', c.file, c.text));
  });
});

describe('regex reader — multi-declarator exports and template literals (mvp-cleanup BR1, BR2)', () => {
  for (const id of ['typescript', 'regex'] as const) {
    it.each(CLEANUP_CASES)(`[${id}] $title`, (c) => {
      const facts = read(id, c.file, c.text);
      expect(facts.exports).toHaveLength(c.exports.length);
      for (const e of c.exports) expect(facts.exports).toContainEqual(expect.objectContaining(e));
      if (c.imports !== undefined) expect(facts.imports).toEqual(c.imports);
    });
  }

  it.each(CLEANUP_CASES)('AC1/AC2: typescript and regex agree — $title', (c) => {
    expect(read('regex', c.file, c.text)).toEqual(read('typescript', c.file, c.text));
  });
});
