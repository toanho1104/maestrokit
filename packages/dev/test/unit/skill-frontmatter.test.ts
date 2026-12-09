import { createHash } from 'node:crypto';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import { sha256Text } from '@maestrokit/core/hash.js';
import { installedSkillText } from '@maestrokit/core/skill-frontmatter.js';
import { INSTALLED_SKILL_KEYS, skillMdParts } from '../helpers/skill-md.js';

// Install rules (BR5): installed SKILL.md frontmatter = name, description, version + two flags; body byte for byte.

const FILE = 'shared/alpha/SKILL.md';
const FLAGS = 'disable-model-invocation: true\nuser-invocable: false\n';
const isInvalid = (e: unknown): boolean =>
  e instanceof MaestroError && e.code === 'PACKAGE_CONTENT_INVALID' && e.paths.includes(FILE);

describe('installedSkillText (BR5)', () => {
  it('AC5: keeps only name, description, version and adds the two flags, in that order (LF)', () => {
    const source = [
      '---',
      'name: alpha',
      'description: Does alpha things.',
      'kind: role',
      'tier: 1',
      'version: 1.2.0',
      'inspired_by: [x (MIT)]',
      '---',
      '# alpha',
      'body line',
      '',
    ].join('\n');
    expect(installedSkillText(source, FILE)).toBe(
      `---\nname: alpha\ndescription: Does alpha things.\nversion: 1.2.0\n${FLAGS}---\n# alpha\nbody line\n`,
    );
  });

  it('AC5: the flags parse as booleans true / false and the keys are exactly the five', () => {
    const out = skillMdParts(installedSkillText('---\nname: a\ndescription: d\nkind: role\nversion: 2.0.1\n---\n# a\n', FILE));
    expect(out?.keys).toEqual(INSTALLED_SKILL_KEYS);
    expect(out?.data['disable-model-invocation']).toBe(true);
    expect(out?.data['user-invocable']).toBe(false);
    expect(out?.data.version).toBe('2.0.1');
  });

  it('AC5: the body after the closing `---` line is kept byte for byte (blank lines, later `---`, no final newline)', () => {
    const body = '\n# alpha\n\n---\n\nkind: not frontmatter\n  indented\ttab\nlast line without newline';
    const out = installedSkillText(`---\nname: alpha\ndescription: d\nversion: 1.0.0\n---\n${body}`, FILE);
    expect(skillMdParts(out)?.body).toBe(body);
    expect(out.endsWith(`---\n${body}`)).toBe(true);
  });

  it('AC5: a description that needs quoting is written as valid YAML and round-trips', () => {
    const description = 'Use when: a, b — c. Also "quoted" and #hash';
    const source = `---\nname: alpha\ndescription: '${description.replace(/'/g, "''")}'\nversion: 1.0.0\n---\n# a\n`;
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(installedSkillText(source, FILE))?.[1] ?? '';
    expect((parse(fm) as Record<string, unknown>).description).toBe(description);
  });

  it('AC5: CRLF source (Windows checkout) → LF frontmatter, body kept as is', () => {
    const source = '---\r\nname: alpha\r\ndescription: d\r\nkind: role\r\nversion: 1.0.0\r\n---\r\n# alpha\r\nline\r\n';
    expect(installedSkillText(source, FILE)).toBe(`---\nname: alpha\ndescription: d\nversion: 1.0.0\n${FLAGS}---\n# alpha\r\nline\r\n`);
  });

  it('AC5: an already trimmed text gives the same text (installed shas stay stable)', () => {
    const once = installedSkillText('---\nname: alpha\ndescription: d\ntier: 2\nversion: 1.0.0\n---\n# a\n', FILE);
    expect(installedSkillText(once, FILE)).toBe(once);
  });

  it.each([
    ['no frontmatter', '# alpha\nno frontmatter\n'],
    ['unclosed frontmatter', '---\nname: alpha\ndescription: d\nversion: 1.0.0\n# alpha\n'],
    ['no name', '---\ndescription: d\nversion: 1.0.0\n---\n# a\n'],
    ['no description', '---\nname: alpha\nversion: 1.0.0\n---\n# a\n'],
    ['no version', '---\nname: alpha\ndescription: d\n---\n# a\n'],
    ['empty file', ''],
  ])('AC5: %s → PACKAGE_CONTENT_INVALID naming the file', (_label, source) => {
    let error: unknown;
    try {
      installedSkillText(source, FILE);
    } catch (e) {
      error = e;
    }
    expect(isInvalid(error), String(error)).toBe(true);
  });
});

describe('sha256Text (BR5)', () => {
  it('AC5: sha256 of the utf8 bytes, lower-case hex', () => {
    const text = 'name — ý\n';
    expect(sha256Text(text)).toBe(createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'));
    expect(sha256Text('')).toMatch(/^[0-9a-f]{64}$/);
  });
});
