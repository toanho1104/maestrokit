import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveImport } from '../../src/core/code/resolve.js';
import { makeTempDir, removeDir, writeText } from '../helpers/temp.js';

// BR3 / AC3: relative paths, tsconfig `paths` + `baseUrl`, extensions .ts .tsx .js .jsx and index.*; packages → null.
let root = '';
let projectDir = '';
const FILES = [
  'src/lib/api.ts',
  'src/lib/util.js',
  'src/lib/legacy.jsx',
  'src/components/Button.tsx',
  'src/components/index.ts',
  'src/features/auth/index.ts',
  'src/features/auth/use-auth.ts',
  'src/features/cart/index.tsx',
];
beforeAll(async () => {
  root = await makeTempDir('mk-resolve-');
  projectDir = path.join(root, 'project');
  for (const f of FILES) await writeText(path.join(projectDir, ...f.split('/')), 'export const x = 1;\n');
});
afterAll(async () => {
  if (root !== '') await removeDir(root);
});

const alias = () => ({ projectDir, paths: { '@/*': ['src/*'] }, baseUrl: '.' });
const plain = () => ({ projectDir, paths: {}, baseUrl: '.' });

describe('resolveImport (BR3, AC3)', () => {
  it('AC3: @/lib/api with paths { "@/*": ["src/*"] } → src/lib/api.ts', () => {
    expect(resolveImport('src/features/auth/use-auth.ts', '@/lib/api', alias())).toBe('src/lib/api.ts');
  });

  it('AC3: ./Button → Button.tsx next to the importer', () => {
    expect(resolveImport('src/components/card.tsx', './Button', plain())).toBe('src/components/Button.tsx');
  });

  it('AC3: react → null', () => {
    expect(resolveImport('src/components/Button.tsx', 'react', alias())).toBeNull();
  });

  it('AC3: a scoped package → null', () => {
    expect(resolveImport('src/app/_layout.tsx', '@expo/vector-icons', alias())).toBeNull();
  });

  it('AC3 (BR3): ../ paths are resolved from the importer folder', () => {
    expect(resolveImport('src/features/auth/use-auth.ts', '../../lib/api', plain())).toBe('src/lib/api.ts');
  });

  it.each([
    ['./util', 'src/lib/util.js'],
    ['./legacy', 'src/lib/legacy.jsx'],
  ])('AC3 (BR3): %s → %s (.js / .jsx)', (spec, expected) => {
    expect(resolveImport('src/lib/api.ts', spec, plain())).toBe(expected);
  });

  it('AC3 (BR3): a folder → its index.ts', () => {
    expect(resolveImport('src/features/settings/settings-screen.tsx', '../auth', plain())).toBe('src/features/auth/index.ts');
  });

  it('AC3 (BR3): an alias to a folder → its index.ts', () => {
    expect(resolveImport('src/app/_layout.tsx', '@/features/auth', alias())).toBe('src/features/auth/index.ts');
  });

  it('AC3 (BR3): a folder → its index.tsx', () => {
    expect(resolveImport('src/app/_layout.tsx', '@/features/cart', alias())).toBe('src/features/cart/index.tsx');
  });

  it('AC3 (BR3): ./components from src/app.ts → src/components/index.ts', () => {
    expect(resolveImport('src/app.ts', './components', plain())).toBe('src/components/index.ts');
  });

  it('AC3 (BR3): paths are relative to baseUrl', () => {
    const ctx = { projectDir, paths: { '@/*': ['*'] }, baseUrl: 'src' };
    expect(resolveImport('src/features/auth/use-auth.ts', '@/lib/api', ctx)).toBe('src/lib/api.ts');
  });

  it('AC3 (BR3): a relative import of a file that does not exist → null', () => {
    expect(resolveImport('src/lib/api.ts', './missing', plain())).toBeNull();
  });

  it('AC3 (BR3): an alias without a paths entry is a package → null', () => {
    expect(resolveImport('src/features/auth/use-auth.ts', '@/lib/api', plain())).toBeNull();
  });

  it('AC3 (plan Interfaces): the result is project-relative POSIX', () => {
    const r = resolveImport('src/features/auth/use-auth.ts', '@/lib/api', alias());
    expect(r).not.toMatch(/\\/);
    expect(path.isAbsolute(r ?? '')).toBe(false);
  });
});

// Step 5 (status.md step 4, dogfooding): TypeScript ESM projects (this repo, NodeNext) write `./x.js` for `x.ts`.
describe('resolveImport — .js specifiers name TypeScript files (BR3)', () => {
  it('AC3 (BR3): ./api.js → src/lib/api.ts when only api.ts exists', () => {
    expect(resolveImport('src/lib/storage.ts', './api.js', plain())).toBe('src/lib/api.ts');
  });

  it('AC3 (BR3): ./Button.jsx → src/components/Button.tsx', () => {
    expect(resolveImport('src/components/card.tsx', './Button.jsx', plain())).toBe('src/components/Button.tsx');
  });

  it('AC3 (BR3): an existing .js file wins over the .ts mapping (./util.js → src/lib/util.js)', () => {
    expect(resolveImport('src/lib/api.ts', './util.js', plain())).toBe('src/lib/util.js');
  });

  it('AC3 (BR3): an alias with .js → the .ts file (@/lib/api.js)', () => {
    expect(resolveImport('src/features/auth/use-auth.ts', '@/lib/api.js', alias())).toBe('src/lib/api.ts');
  });

  it('AC3 (BR3): ./missing.js → null', () => {
    expect(resolveImport('src/lib/api.ts', './missing.js', plain())).toBeNull();
  });
});

// spec 2026-11-30-mvp-cleanup BR3 / AC3: the `paths` pattern with the longest prefix before `*` wins, as in TypeScript.
describe('resolveImport — paths pattern order (mvp-cleanup BR3, AC3)', () => {
  let orderRoot = '';
  let orderDir = '';
  beforeAll(async () => {
    orderRoot = await makeTempDir('mk-resolve-order-');
    orderDir = path.join(orderRoot, 'project');
    // both candidates exist, so only the pattern choice decides the result
    for (const f of ['src/components/Button.tsx', 'src/ui/Button.tsx', 'src/config.ts', 'src/ui/config.ts']) {
      await writeText(path.join(orderDir, ...f.split('/')), 'export const x = 1;\n');
    }
  });
  afterAll(async () => {
    if (orderRoot !== '') await removeDir(orderRoot);
  });
  const ctx = (paths: Record<string, string[]>) => ({ projectDir: orderDir, paths, baseUrl: '.' });

  it('AC3: @/* listed first — @/components/Button → src/ui/Button.tsx (longest prefix wins)', () => {
    const paths = { '@/*': ['src/*'], '@/components/*': ['src/ui/*'] };
    expect(resolveImport('src/app.ts', '@/components/Button', ctx(paths))).toBe('src/ui/Button.tsx');
  });

  it('AC3: @/components/* listed first — @/components/Button → src/ui/Button.tsx', () => {
    const paths = { '@/components/*': ['src/ui/*'], '@/*': ['src/*'] };
    expect(resolveImport('src/app.ts', '@/components/Button', ctx(paths))).toBe('src/ui/Button.tsx');
  });

  it('AC3: the shorter pattern still serves specifiers the longer one does not match', () => {
    const paths = { '@/*': ['src/*'], '@/components/*': ['src/ui/*'] };
    expect(resolveImport('src/app.ts', '@/config', ctx(paths))).toBe('src/config.ts');
  });

  it('BR3: an exact pattern beats any wildcard, whatever the order', () => {
    const exactLast = { '@/*': ['src/*'], '@/config': ['src/ui/config.ts'] };
    const exactFirst = { '@/config': ['src/ui/config.ts'], '@/*': ['src/*'] };
    expect(resolveImport('src/app.ts', '@/config', ctx(exactLast))).toBe('src/ui/config.ts');
    expect(resolveImport('src/app.ts', '@/config', ctx(exactFirst))).toBe('src/ui/config.ts');
  });

  it('BR3: equal prefixes keep tsconfig order', () => {
    const plainFirst = { '@/*': ['src/*'], '@/*Button': ['src/ui/Button.tsx'] };
    const suffixFirst = { '@/*Button': ['src/ui/Button.tsx'], '@/*': ['src/*'] };
    expect(resolveImport('src/app.ts', '@/components/Button', ctx(plainFirst))).toBe('src/components/Button.tsx');
    expect(resolveImport('src/app.ts', '@/components/Button', ctx(suffixFirst))).toBe('src/ui/Button.tsx');
  });
});

// spec 2026-11-30-mvp-cleanup BR4 / AC4: extension swaps (.js → .ts/.tsx, .jsx → .tsx, .mjs → .mts, .cjs → .cts).
describe('resolveImport — extension swaps (mvp-cleanup BR4, AC4)', () => {
  let swapRoot = '';
  let swapDir = '';
  beforeAll(async () => {
    swapRoot = await makeTempDir('mk-resolve-swap-');
    swapDir = path.join(swapRoot, 'project');
    for (const f of ['src/ui/Button.tsx', 'src/ui/Icon.jsx', 'src/lib/esm.mts', 'src/lib/common.cts', 'src/lib/both.ts', 'src/lib/both.tsx', 'src/lib/real.js', 'src/lib/real.tsx']) {
      await writeText(path.join(swapDir, ...f.split('/')), 'export const x = 1;\n');
    }
  });
  afterAll(async () => {
    if (swapRoot !== '') await removeDir(swapRoot);
  });
  const ctx = () => ({ projectDir: swapDir, paths: { '@/*': ['src/*'] }, baseUrl: '.' });

  it('AC4: ./Button.js → src/ui/Button.tsx when only .tsx exists', () => {
    expect(resolveImport('src/ui/card.tsx', './Button.js', ctx())).toBe('src/ui/Button.tsx');
  });

  it('AC4: an alias with .js → the .tsx file (@/ui/Button.js)', () => {
    expect(resolveImport('src/app.ts', '@/ui/Button.js', ctx())).toBe('src/ui/Button.tsx');
  });

  it('BR4: ./esm.mjs → src/lib/esm.mts', () => {
    expect(resolveImport('src/lib/a.ts', './esm.mjs', ctx())).toBe('src/lib/esm.mts');
  });

  it('BR4: ./common.cjs → src/lib/common.cts', () => {
    expect(resolveImport('src/lib/a.ts', './common.cjs', ctx())).toBe('src/lib/common.cts');
  });

  it('BR4 (plan P4): .js tries .ts before .tsx', () => {
    expect(resolveImport('src/lib/a.ts', './both.js', ctx())).toBe('src/lib/both.ts');
  });

  it('BR4 (plan P4): the file as written is tried first (./real.js → real.js, not real.tsx)', () => {
    expect(resolveImport('src/lib/a.ts', './real.js', ctx())).toBe('src/lib/real.js');
  });

  it('BR4: an existing .jsx file is kept (./Icon.jsx → Icon.jsx)', () => {
    expect(resolveImport('src/ui/card.tsx', './Icon.jsx', ctx())).toBe('src/ui/Icon.jsx');
  });

  it('BR4: .mjs/.cjs with no swap target → null', () => {
    expect(resolveImport('src/lib/a.ts', './none.mjs', ctx())).toBeNull();
    expect(resolveImport('src/lib/a.ts', './none.cjs', ctx())).toBeNull();
  });
});
