import { describe, expect, it } from 'vitest';
import { buildLookup, parseKeywords, whereWeAre, type LookupFile } from '@maestrokit/core/flow-tools/lookup.js';

const file = (source: LookupFile['source'], name: string, text: string): LookupFile => ({ source, file: name, text });

describe('flow-tools lookup (pure)', () => {
  it('AC2: parseKeywords lowercases and drops words of 1 character', () => {
    expect(parseKeywords(['Pasta', 'a', 'X', 'Sauce'])).toEqual(['pasta', 'sauce']);
    expect(parseKeywords(['a', 'b'])).toEqual([]);
  });

  it('AC2: whereWeAre returns the "## Where we are" section up to the next "## " heading, null when absent', () => {
    const idx = '# Notes\n\n## Where we are\nPhase one.\nScope: small.\n\n## Next\nlater\n';
    expect(whereWeAre(idx)).toBe('## Where we are\nPhase one.\nScope: small.');
    expect(whereWeAre('# Notes\n\nnothing\n')).toBeNull();
  });

  it('AC2: a rare word outranks a common one, hits are capped at 5 and `total` counts all', () => {
    const common = Array.from({ length: 8 }, (_, i) => `update line ${String(i)}`).join('\n');
    const report = buildLookup({
      words: ['update', 'kept'],
      files: [file('notes', '.maestrokit/notes/topics/a.md', `${common}\nthe kept thing\n`), file('plan', '.maestrokit/plan.md', '| X1 | update plan |\n')],
    });
    const notes = report.sources.find((s) => s.name === 'notes');
    expect(notes?.total).toBe(9);
    expect(notes?.hits).toHaveLength(5);
    expect(notes?.hits[0]).toEqual({ file: '.maestrokit/notes/topics/a.md', line: 9, text: 'the kept thing' });
    expect(report.sources.map((s) => s.name)).toEqual(['notes', 'plan', 'decisions', 'knowledge']);
    expect(report.sources.find((s) => s.name === 'decisions')).toEqual({ name: 'decisions', total: 0, hits: [] });
  });

  it('AC2: hit text is trimmed and cut to 220 characters', () => {
    const report = buildLookup({ words: ['zzz'], files: [file('knowledge', '.maestrokit/knowledge/index.md', `  zzz ${'x'.repeat(400)}\n`)] });
    const text = report.sources.find((s) => s.name === 'knowledge')?.hits[0]?.text ?? '';
    expect(text).toHaveLength(220);
    expect(text.startsWith('zzz x')).toBe(true);
  });
});
