import { describe, expect, it } from 'vitest';
import { CODEX_FLOW_BLOCK, codexRulesText, rewriteForCodex } from '../../src/core/codex.js';
import { prefixRulePatterns } from '../helpers/codex.js';

// Codex support — install-time text rewrite (BR3, AC3) and the rules file (BR5, AC5).

describe('rewriteForCodex (AC3, BR3)', () => {
  it('AC3: .claude/ paths → the Codex layout', () => {
    expect(rewriteForCodex('Run `.claude/commands/mk-fix.md` exactly')).toBe('Run `.agents/skills/mk-fix/SKILL.md` exactly');
    // Changed for step skills out (BR2): mk-rules and mk-tester are step files on Codex; step skills are not in the skill folders.
    expect(rewriteForCodex('Read `.claude/skills/rn-core/SKILL.md` and `.claude/skills/rn-testing/`')).toBe(
      'Read `.agents/skills/rn-core/SKILL.md` and `.agents/skills/rn-testing/`',
    );
  });

  it('step skills out AC2: `.claude/rules/mk-rules.md` / `.claude/agents/mk-tester.md` → `.maestrokit/steps/mk-rules.md` / `mk-tester.md`', () => {
    expect(rewriteForCodex('rules in `.claude/rules/mk-rules.md` load')).toBe('rules in `.maestrokit/steps/mk-rules.md` load');
    expect(rewriteForCodex('the agent `.claude/agents/mk-tester.md`')).toBe('the agent `.maestrokit/steps/mk-tester.md`');
    expect(rewriteForCodex('Run `.claude/commands/mk-fix.md` exactly')).toBe('Run `.agents/skills/mk-fix/SKILL.md` exactly');
  });

  it('step skills out AC3: .maestrokit/steps/ paths are left alone', () => {
    for (const t of [
      'Read `.maestrokit/steps/mk-plan/SKILL.md` first',
      'its skill file `.maestrokit/steps/<skill>/SKILL.md` (the Skill column)',
      '`.maestrokit/steps/mk-plan/references/structure-first.md`',
      '`.maestrokit/steps/mk-rules.md` and `.maestrokit/steps/mk-tester.md`',
    ]) {
      expect(rewriteForCodex(t), t).toBe(t);
    }
  });

  it('AC3: /mk-x as a command (start, space, backtick, parenthesis) → $mk-x; path segments stay', () => {
    expect(rewriteForCodex('/mk-feat first')).toBe('$mk-feat first');
    expect(rewriteForCodex('run /mk-learn now')).toBe('run $mk-learn now');
    expect(rewriteForCodex('a `/mk-fix-notest` flow')).toBe('a `$mk-fix-notest` flow');
    expect(rewriteForCodex('(/mk-feat-notest)')).toBe('($mk-feat-notest)');
    expect(rewriteForCodex('line one\n/mk-fix line two')).toBe('line one\n$mk-fix line two');
    for (const keep of ['agents/tester/mk-tester.md', '.maestrokit/specs/x/status.md', 'https://example.com/mk-feat']) {
      expect(rewriteForCodex(keep)).toBe(keep);
    }
  });

  it('AC3: $ARGUMENTS → the request after the skill name', () => {
    expect(rewriteForCodex('Input: `$ARGUMENTS`.')).toBe('Input: `the request after the skill name`.');
  });
});

describe('CODEX_FLOW_BLOCK (step skills out AC2, BR2)', () => {
  it('AC2: names .maestrokit/steps/mk-rules.md and .maestrokit/steps/mk-tester.md, no .agents/skills/mk- path', () => {
    expect(CODEX_FLOW_BLOCK).toContain('`.maestrokit/steps/mk-rules.md`');
    expect(CODEX_FLOW_BLOCK).toContain('You are mk-tester: read `.maestrokit/steps/mk-tester.md`');
    expect(CODEX_FLOW_BLOCK).not.toMatch(/\.agents\/skills\/(mk-|<skill>)/);
  });
});

describe('codexRulesText (AC5, BR5)', () => {
  it('AC5: one allow prefix_rule per prefix, words split on spaces', () => {
    const text = codexRulesText(['npx maestrokit', 'git ls-files', 'npm run typecheck']);
    expect(prefixRulePatterns(text)).toEqual([['npx', 'maestrokit'], ['git', 'ls-files'], ['npm', 'run', 'typecheck']]);
    expect(text.match(/prefix_rule\(/g)).toHaveLength(3);
  });

  it('AC5: no prefixes → no prefix_rule', () => {
    expect(codexRulesText([])).not.toContain('prefix_rule');
  });
});
