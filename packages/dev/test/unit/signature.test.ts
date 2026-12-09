// Signatures in the code map (BR2): `signatureText` and the `signature` each reader writes on an export.
import { describe, expect, it } from 'vitest';
import { createDartReader } from '@maestrokit/core/code/dart-reader.js';
import { createRegexReader } from '@maestrokit/core/code/regex-reader.js';
import { loadReader, signatureText, type CodeReader } from '@maestrokit/core/code/reader.js';
import { REPO_ROOT } from '../helpers/temp.js';

const signatures = (reader: CodeReader, file: string, text: string): Map<string, string | undefined> =>
  new Map(reader.read(file, text).exports.map((e) => [e.kind === 'default' ? 'default' : e.name, e.signature]));

/** One JS/TS file with every declaration kind the plan names. */
const TS_SOURCE = [
  'export function f(x: number): string {',
  '  return String(x);',
  '}',
  'export async function load(id: string): Promise<void> {}',
  'export const MAX: number = 3;',
  'export class Box<T> extends Base {',
  '  value?: T;',
  '}',
  'export interface Props {',
  '  a: string;',
  '}',
  'export type Id = string | number;',
  'export enum Color { Red, Green }',
  'export const add = (a: number, b: number): number => a + b;',
  'export default function main(): void {}',
  "export { other as renamed } from './other';",
  '',
].join('\n');

describe('signatureText (BR2, AC2)', () => {
  it('AC2: strips export/default, collapses whitespace to one line, cuts at 160 chars with `…`', () => {
    expect(signatureText('export default function g(a: number): void')).toBe('function g(a: number): void');
    const multi = signatureText('export function h(\n  a: number,\n  b: string,\n): void');
    expect(multi).not.toMatch(/\n|\s{2}/);
    expect(multi.startsWith('function h(')).toBe(true);
    expect(multi.endsWith('): void')).toBe(true);
    const exact = `const x: ${'A'.repeat(160 - 'const x: '.length)}`;
    expect(signatureText(exact)).toBe(exact);
    const long = signatureText(`function long(${'a: number, '.repeat(30)}): void`);
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe.each([
  { id: 'typescript', reader: (): Promise<CodeReader> => loadReader(REPO_ROOT) },
  { id: 'regex', reader: (): Promise<CodeReader> => Promise.resolve(createRegexReader()) },
])('$id reader signatures (BR2, AC1, AC2)', ({ id, reader }) => {
  it(`${id === 'typescript' ? 'AC1' : 'AC2'}: declaration heads without body or value, re-exports without a signature`, async () => {
    const r = await reader();
    expect(r.id).toBe(id);
    const s = signatures(r, 'src/a.ts', TS_SOURCE);
    expect(s.get('f')).toBe('function f(x: number): string');
    expect(s.get('load')).toBe('async function load(id: string): Promise<void>');
    expect(s.get('MAX')).toBe('const MAX: number');
    expect(s.get('Box')).toBe('class Box<T> extends Base');
    expect(s.get('Props')).toBe('interface Props');
    expect(s.get('Id')).toMatch(/^type Id = string \| number;?$/);
    expect(s.get('Color')).toBe('enum Color');
    expect(s.get('add')?.startsWith('const add = (a: number, b: number): number')).toBe(true);
    expect(s.get('add')).not.toContain('a + b');
    expect(s.get('default')).toBe('function main(): void');
    expect(s.has('renamed')).toBe(true);
    expect(s.get('renamed')).toBeUndefined();
  });
});

describe('dart reader signatures (BR2, AC2)', () => {
  it('AC2: `int add(int a, int b) =>` → `int add(int a, int b)`; a body `{` and a class head are cut the same way', () => {
    const s = signatures(
      createDartReader(),
      'lib/math.dart',
      [
        'int add(int a, int b) => a + b;',
        'String greet(String name) {',
        '  return name;',
        '}',
        'class Counter extends ChangeNotifier {',
        '  int value = 0;',
        '}',
        '',
      ].join('\n'),
    );
    expect(s.get('add')).toBe('int add(int a, int b)');
    expect(s.get('greet')).toBe('String greet(String name)');
    expect(s.get('Counter')).toBe('class Counter extends ChangeNotifier');
  });
});
