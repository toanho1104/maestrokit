import { describe, expect, it } from 'vitest';
import {
  ANTIGRAVITY_AGENTS_DIR, ANTIGRAVITY_FLOW_BLOCK, antigravityAgentText, antigravitySkillFromSource, antigravityStepText, rewriteForAntigravity,
} from '@maestrokit/core/antigravity.js';
import { MaestroError } from '@maestrokit/core/errors.js';
import { bodyOf, parsedFrontmatter } from '../helpers/codex.js';

// Antigravity support — install-time text (BR1, BR2, BR3; AC1, AC2, AC3).

const FLOW_SOURCE = [
  '---',
  'description: Build one feature — see /mk-fix for bugs.',
  '---',
  '',
  '# mk-feat',
  'Input: `$ARGUMENTS`. Rules in `.claude/rules/mk-rules.md`; then run /mk-fix.',
  '',
].join('\n');

describe('rewriteForAntigravity (AC1, BR1)', () => {
  it('AC1: .claude/ paths → the Antigravity layout; $ARGUMENTS and CLAUDE.md rewritten; /mk-x commands and other paths stay', () => {
    expect(rewriteForAntigravity('Run `.claude/commands/mk-fix.md` exactly')).toBe('Run `.agents/skills/mk-fix/SKILL.md` exactly');
    expect(rewriteForAntigravity('the agent `.claude/agents/mk-tester.md`')).toBe('the agent `.agents/agents/mk-tester.md`');
    expect(rewriteForAntigravity('rules in `.claude/rules/mk-rules.md` load')).toBe('rules in `.maestrokit/steps/mk-rules.md` load');
    expect(rewriteForAntigravity('Read `.claude/skills/rn-core/SKILL.md` and `.claude/skills/*-testing/`')).toBe(
      'Read `.agents/skills/rn-core/SKILL.md` and `.agents/skills/*-testing/`',
    );
    expect(rewriteForAntigravity('Input: `$ARGUMENTS`.')).toBe('Input: `the request after the skill name`.');
    expect(rewriteForAntigravity('see `CLAUDE.md` first')).toBe('see `AGENTS.md` first');
    for (const keep of ['/mk-feat first', 'run /mk-learn now', 'a `/mk-fix-fast` flow', '(/mk-feat-fast)', '`.maestrokit/steps/mk-plan/SKILL.md`']) {
      expect(rewriteForAntigravity(keep), keep).toBe(keep);
    }
  });

  it('AC1: a command without a description → PACKAGE_CONTENT_INVALID naming the file', () => {
    let error: unknown;
    try {
      antigravitySkillFromSource('flow', 'mk-feat', '---\nname: mk-feat\n---\n# body\n', 'commands/mk-feat.md');
    } catch (e) {
      error = e;
    }
    expect(error instanceof MaestroError && error.code === 'PACKAGE_CONTENT_INVALID').toBe(true);
    expect((error as MaestroError).paths).toEqual(['commands/mk-feat.md']);
  });
});

describe('Antigravity flow skill and tester text (AC2, BR2)', () => {
  it('AC2: flow SKILL.md → name + "Run only when the user types /<name>. " + description; body starts with the Antigravity block, then the rewritten source', () => {
    const t = antigravitySkillFromSource('flow', 'mk-feat', FLOW_SOURCE, 'commands/mk-feat.md');
    const fm = parsedFrontmatter(t);
    expect(Object.keys(fm).sort()).toEqual(['description', 'name']);
    expect(fm.name).toBe('mk-feat');
    expect(fm.description).toBe('Run only when the user types /mk-feat. Build one feature — see /mk-fix for bugs.');
    const body = bodyOf(t).replace(/^\n+/, '');
    expect(body.startsWith(ANTIGRAVITY_FLOW_BLOCK.trimEnd())).toBe(true);
    expect(body).toContain('Input: `the request after the skill name`. Rules in `.maestrokit/steps/mk-rules.md`; then run /mk-fix.');
    expect(body).not.toContain('.claude/');
  });

  it('AC2: ANTIGRAVITY_FLOW_BLOCK names mk-rules, invoke_subagent for mk-tester, a fresh context and the ⚠ fallback', () => {
    for (const needle of ['`.maestrokit/steps/mk-rules.md`', 'invoke_subagent', 'mk-tester', '⚠ tester not independent']) {
      expect(ANTIGRAVITY_FLOW_BLOCK, needle).toContain(needle);
    }
    expect(ANTIGRAVITY_FLOW_BLOCK).not.toContain('$mk-');
    expect(ANTIGRAVITY_AGENTS_DIR).toBe('.agents/agents');
  });

  it('AC2: antigravityAgentText → frontmatter name, description, tools, subagent: true, mainAgent: false, model: inherit; body rewritten', () => {
    const src = '---\nname: mk-tester\ndescription: Tester of /mk-feat.\ntools: Read, Write\nmodel: inherit\n---\n\nYou are **mk-tester**. Read `.claude/skills/*-testing/`.\n';
    const t = antigravityAgentText('mk-tester', src, 'agents/tester/mk-tester.md');
    expect(parsedFrontmatter(t)).toEqual({
      name: 'mk-tester',
      description: 'Tester of /mk-feat.',
      tools: ['read_file', 'edit_file', 'write_file', 'run_command'],
      subagent: true,
      mainAgent: false,
      model: 'inherit',
    });
    expect(bodyOf(t)).toContain('You are **mk-tester**. Read `.agents/skills/*-testing/`.');
  });
});

describe('antigravityStepText (AC3, BR3)', () => {
  it('AC3: the mk-rules step file → source body without frontmatter, rewritten, /mk-x kept', () => {
    const t = antigravityStepText('---\ndescription: x\n---\n\n# Rules\nSee `.claude/rules/mk-rules.md` and /mk-feat.\n', 'rules/mk-rules.md');
    expect(t.startsWith('---')).toBe(false);
    expect(t).toContain('# Rules\nSee `.maestrokit/steps/mk-rules.md` and /mk-feat.');
  });
});
