import { describe, expect, it } from 'vitest';
import * as codex from '../../src/core/codex.js';

// Step files without Codex notes (BR2, AC2): stripCodexNotes removes ` (`$mk-x` on Codex)` and `; `$…` on Codex`, nothing else.
// Imported as a namespace so the rest of the suite loads before the export exists.

const strip = (text: string): string => {
  const fn = (codex as Record<string, unknown>).stripCodexNotes;
  if (typeof fn !== 'function') throw new Error('stripCodexNotes is not exported from src/core/codex.ts');
  return (fn as (t: string) => string)(text);
};

describe('stripCodexNotes (AC2, BR2)', () => {
  it('AC2: removes both note forms, every occurrence; the other lines and other Codex text stay byte for byte', () => {
    const input = [
      '# skill',
      'say why in one line and recommend `/mk-fix` (`$mk-fix` on Codex); the developer picks **switch** or **keep** building.',
      'with the same description in `bug.md` (from `/mk-feat-notest`: `/mk-fix-notest`; `$…` on Codex).',
      'recommend `/mk-feat` (`$mk-feat` on Codex); then (from `/mk-fix-notest`: `/mk-feat-notest`; `$…` on Codex).',
      '(`.claude/skills/` on Claude Code, `.agents/skills/` on Codex and Antigravity)',
      '',
    ].join('\n');
    expect(strip(input)).toBe(
      [
        '# skill',
        'say why in one line and recommend `/mk-fix`; the developer picks **switch** or **keep** building.',
        'with the same description in `bug.md` (from `/mk-feat-notest`: `/mk-fix-notest`).',
        'recommend `/mk-feat`; then (from `/mk-fix-notest`: `/mk-feat-notest`).',
        '(`.claude/skills/` on Claude Code, `.agents/skills/` on Codex and Antigravity)',
        '',
      ].join('\n'),
    );
  });
});
