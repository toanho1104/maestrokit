import { describe, expect, it } from 'vitest';
import {
  CURSOR_AGENTS_DIR, CURSOR_FLOW_BLOCK, CURSOR_SKILLS_DIR, cursorAgentText, cursorSkillFromSource, cursorStepText, rewriteForCursor,
} from '@maestrokit/core/cursor.js';
import { MaestroError } from '@maestrokit/core/errors.js';
import { bodyOf, parsedFrontmatter } from '../helpers/codex.js';

// Cursor support — install-time text (BR1, BR2, BR3, BR4; AC1, AC2, AC3, AC4).

const FLOW_SOURCE = [
  '---',
  'description: Build one feature — see /mk-fix for bugs.',
  '---',
  '',
  '# mk-feat',
  'Input: `$ARGUMENTS`. Rules in `.claude/rules/mk-rules.md`; then run /mk-fix.',
  '',
].join('\n');

describe('rewriteForCursor (AC1, BR1)', () => {
  it('AC1: .claude/ paths → the Cursor layout; $ARGUMENTS and CLAUDE.md rewritten; /mk-x commands and other paths stay', () => {
    expect(rewriteForCursor('Run `.claude/commands/mk-fix.md` exactly')).toBe('Run `.cursor/skills/mk-fix/SKILL.md` exactly');
    expect(rewriteForCursor('the agent `.claude/agents/mk-tester.md`')).toBe('the agent `.cursor/agents/mk-tester.md`');
    expect(rewriteForCursor('rules in `.claude/rules/mk-rules.md` load')).toBe('rules in `.maestrokit/steps/mk-rules.md` load');
    expect(rewriteForCursor('Read `.claude/skills/rn-core/SKILL.md` and `.claude/skills/*-testing/`')).toBe(
      'Read `.cursor/skills/rn-core/SKILL.md` and `.cursor/skills/*-testing/`',
    );
    expect(rewriteForCursor('Input: `$ARGUMENTS`.')).toBe('Input: `the request after the skill name`.');
    expect(rewriteForCursor('see `CLAUDE.md` first')).toBe('see `AGENTS.md` first');
    for (const keep of ['/mk-feat first', 'run /mk-learn now', 'a `/mk-fix-fast` flow', '(/mk-feat-fast)', '`.maestrokit/steps/mk-plan/SKILL.md`']) {
      expect(rewriteForCursor(keep), keep).toBe(keep);
    }
    expect(CURSOR_SKILLS_DIR).toBe('.cursor/skills');
    expect(CURSOR_AGENTS_DIR).toBe('.cursor/agents');
  });

  it('AC1: a command without a description → PACKAGE_CONTENT_INVALID naming the file', () => {
    let error: unknown;
    try {
      cursorSkillFromSource('flow', 'mk-feat', '---\nname: mk-feat\n---\n# body\n', 'commands/mk-feat.md');
    } catch (e) {
      error = e;
    }
    expect(error instanceof MaestroError && error.code === 'PACKAGE_CONTENT_INVALID').toBe(true);
    expect((error as MaestroError).paths).toEqual(['commands/mk-feat.md']);
  });
});

describe('Cursor flow skill and tester text (AC2, BR1, BR2)', () => {
  it('AC2: flow SKILL.md → name, the source description, disable-model-invocation: true; body starts with the Cursor block, then the rewritten source', () => {
    const t = cursorSkillFromSource('flow', 'mk-feat', FLOW_SOURCE, 'commands/mk-feat.md');
    expect(parsedFrontmatter(t)).toEqual({
      name: 'mk-feat',
      description: 'Build one feature — see /mk-fix for bugs.',
      'disable-model-invocation': true,
    });
    const body = bodyOf(t).replace(/^\n+/, '');
    expect(body.startsWith(CURSOR_FLOW_BLOCK.trimEnd())).toBe(true);
    expect(body).toContain('Input: `the request after the skill name`. Rules in `.maestrokit/steps/mk-rules.md`; then run /mk-fix.');
    expect(body).not.toContain('.claude/');
  });

  it('AC2: CURSOR_FLOW_BLOCK names the mk-rules step file, the mk-tester subagent, a fresh context and the ⚠ fallback', () => {
    for (const needle of ['`.maestrokit/steps/mk-rules.md`', 'mk-tester', 'subagent', 'fresh context', '⚠ tester not independent']) {
      expect(CURSOR_FLOW_BLOCK, needle).toContain(needle);
    }
    expect(CURSOR_FLOW_BLOCK).not.toContain('$mk-');
    expect(CURSOR_FLOW_BLOCK).not.toContain('.claude/');
  });

  it('AC2: cursorAgentText → frontmatter exactly name, description, model: inherit; body rewritten', () => {
    const src = '---\nname: mk-tester\ndescription: Tester of /mk-feat.\ntools: Read, Write\nmodel: inherit\n---\n\nYou are **mk-tester**. Read `.claude/skills/*-testing/`.\n';
    const t = cursorAgentText('mk-tester', src, 'agents/tester/mk-tester.md');
    expect(parsedFrontmatter(t)).toEqual({ name: 'mk-tester', description: 'Tester of /mk-feat.', model: 'inherit' });
    expect(bodyOf(t)).toContain('You are **mk-tester**. Read `.cursor/skills/*-testing/`.');
  });
});

describe('cursorStepText (AC3, BR3)', () => {
  it('AC3: the mk-rules step file → source body without frontmatter, rewritten, /mk-x kept', () => {
    const t = cursorStepText('---\ndescription: x\n---\n\n# Rules\nSee `.claude/rules/mk-rules.md` and /mk-feat.\n', 'rules/mk-rules.md');
    expect(t.startsWith('---')).toBe(false);
    expect(t).toContain('# Rules\nSee `.maestrokit/steps/mk-rules.md` and /mk-feat.');
  });
});

describe('Cursor stack skill text (AC4, BR4)', () => {
  it('AC4: a stack skill SKILL.md → name + description + disable-model-invocation: true (no Cursor block); body rewritten', () => {
    const src = '---\nname: rn-core\ndescription: React Native rules.\nversion: 1.0.0\n---\n\n# rn-core\nSee `.claude/skills/rn-testing/SKILL.md`.\n';
    const t = cursorSkillFromSource('skill', 'rn-core', src, 'tech/frameworks/react-native/rn-core/SKILL.md');
    expect(parsedFrontmatter(t)).toEqual({ name: 'rn-core', description: 'React Native rules.', 'disable-model-invocation': true });
    const body = bodyOf(t);
    expect(body).toContain('See `.cursor/skills/rn-testing/SKILL.md`.');
    expect(body).not.toContain(CURSOR_FLOW_BLOCK.trim());
  });
});
