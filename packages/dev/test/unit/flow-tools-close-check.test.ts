import { describe, expect, it } from 'vitest';
import { lostDecisions, parseStatus } from '@maestrokit/core/flow-tools/close-check.js';

const table = (c5: string): string => `# P\nBase: abc1234\n\n| Step | Who | State |\n|---|---|---|\n| C1 tests | tester | done |\n| C5 close | main | ${c5} |\n`;

describe('flow-tools close-check (pure)', () => {
  it.each([
    ['todo', true],
    ['done', false],
  ])('AC3: parseStatus: C5 state "%s" → open = %s', (state, open) => {
    expect(parseStatus(table(state)).openC5).toBe(open);
  });

  it('AC3: parseStatus reads Base, Decisions at start and Notes: none', () => {
    const s = parseStatus('# P\nBase: abc1234\nDecisions at start: D1, D7\nNotes: none — wording only\n\n| C5 close | main | todo |\n');
    expect(s.base).toBe('abc1234');
    expect(s.decisionsAtStart).toEqual(['D1', 'D7']);
    expect(s.notesNone).toBe('wording only');
    expect(parseStatus('# P\n| C5 close | main | todo |\n')).toMatchObject({ base: null, decisionsAtStart: [], notesNone: null });
  });

  it('AC4: lostDecisions lists the IDs of the start line that no longer have a row', () => {
    const decisions = '| ID | Text |\n|---|---|\n| D1 | a |\n| D3 | c |\n';
    expect(lostDecisions(['D1', 'D2', 'D3'], decisions)).toEqual(['D2']);
    expect(lostDecisions(['D1'], decisions)).toEqual([]);
  });
});
