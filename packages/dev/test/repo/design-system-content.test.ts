// Design system in code: the `mk-design-system` step skill, the plan reference pointer, mk-test lines, README and changeset (content checks).
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { changesetPath, fileAt, repoPath } from '../helpers/repo-root.js';

const read = async (rel: string): Promise<string> => (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');
const SKILL = 'shared/mk-design-system/SKILL.md';
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const lineCount = (t: string): number => t.replace(/\n$/, '').split('\n').length;
/** Lines of the mode whose bold or heading label starts with `label` (up to the next mode label / heading). */
function mode(t: string, label: string): string[] {
  const lines = t.split('\n');
  const isLabel = (l: string): boolean => /^(#{2,4} |[-*] \*\*|\*\*)/.test(l);
  const start = lines.findIndex((l) => isLabel(l) && l.toLowerCase().replace(/[*#-]/g, '').trim().startsWith(label));
  if (start < 0) return [];
  const end = lines.findIndex((l, i) => i > start && isLabel(l));
  return lines.slice(start, end < 0 ? undefined : end).filter((l) => l.trim() !== '');
}

describe('AC1: mk-design-system step skill', () => {
  it('AC1: has frontmatter name + version and is at most 70 lines', async () => {
    const t = await read(SKILL);
    expect(frontmatter(t)).toMatch(/^name: mk-design-system$/m);
    expect(frontmatter(t)).toMatch(/^version: \d+\.\d+\.\d+$/m);
    expect(lineCount(t)).toBeLessThanOrEqual(70);
  });

  it.each(['new', 'add component', 'extract', 'tidy'])('AC1: mode "%s" is present and at most 8 lines', async (m) => {
    const body = mode(await read(SKILL), m);
    expect(body.length, `mode ${m}`).toBeGreaterThan(0);
    expect(body.length).toBeLessThanOrEqual(8);
  });

  it('AC1: new mode starts from the references and offers 2–3 plain style options when there is none', async () => {
    const t = mode(await read(SKILL), 'new').join('\n').toLowerCase();
    expect(t).toMatch(/reference/);
    expect(t).toMatch(/2[–-]3/);
    expect(t).toMatch(/style options?/);
  });

  it('AC1: add component mode builds one component on existing tokens and lists a new token for approval', async () => {
    const t = mode(await read(SKILL), 'add component').join('\n').toLowerCase();
    expect(t).toMatch(/one component/);
    expect(t).toMatch(/existing tokens/);
    expect(t).toMatch(/new token/);
    expect(t).toMatch(/approv/);
  });

  it('AC1: tidy mode: small token set, Mapping table, new code uses tokens, old screens move when touched, no whole-app rewrite', async () => {
    const t = mode(await read(SKILL), 'tidy').join('\n');
    expect(t).toMatch(/small token set/i);
    expect(t).toContain('Mapping:');
    expect(t).toMatch(/raw value/i);
    expect(t).toMatch(/new code/i);
    expect(t).toMatch(/touch/i);
    expect(t).toMatch(/never[^\n]*whole[- ]app rewrite/i);
  });
});

describe('AC2: mk-design-system output', () => {
  it('AC2: names the design-system.md parts Tokens, Components, Patterns, Mapping (tidy only) and Sources', async () => {
    const t = await read(SKILL);
    expect(t).toContain('design-system.md');
    for (const part of ['Tokens:', 'Components:', 'Patterns:', 'Mapping:', 'Sources:']) expect(t, part).toContain(part);
    expect(t).toMatch(/colou?r/i);
    expect(t).toMatch(/radius/i);
    expect(t).toMatch(/Mapping:[^\n]*(only|tidy)|(only|tidy)[^\n]*Mapping:/i);
  });

  it('AC2: tasks for the developer: theme / token file, base components with variants and disabled / pressed / focus states', async () => {
    const t = (await read(SKILL)).toLowerCase();
    expect(t).toMatch(/theme/);
    expect(t).toMatch(/token file/);
    expect(t).toMatch(/base components?/);
    expect(t).toMatch(/variants?/);
    for (const s of ['disabled', 'pressed', 'focus']) expect(t, s).toContain(s);
  });

  it('AC2: a gallery screen shows every token and component, development only, at the place structure.md names', async () => {
    const t = (await read(SKILL)).toLowerCase();
    expect(t).toMatch(/gallery/);
    expect(t).toMatch(/every token and (every )?component/);
    expect(t).toMatch(/development only|only in development/);
    expect(t).toContain('structure.md');
  });
});

describe('AC3: reference rules', () => {
  it('AC3: colours read from an image are estimates, marked (estimate), confirmed by the user or replaced by exact values', async () => {
    const t = await read(SKILL);
    expect(t).toContain('(estimate)');
    expect(t).toMatch(/image/i);
    expect(t).toMatch(/confirm/i);
    expect(t).toMatch(/exact values?/i);
  });

  it('AC3: a font is never guessed from an image (ask, or the platform font)', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/font[^\n]*never guess|never guess[^\n]*font/i);
    expect(t).toMatch(/platform font/i);
  });

  it('AC3: style only — never copy logos, brand marks, images or text of another product', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/style only/i);
    expect(t).toMatch(/never copy/i);
    for (const w of ['logos', 'brand marks', 'images', 'text']) expect(t, w).toContain(w);
  });

  it('AC3: the user\'s exact values always win', async () => {
    expect(await read(SKILL)).toMatch(/exact values[^\n]*always win|always win[^\n]*exact values/i);
  });
});

describe('AC4: dev ui-design pointer and mk-test lines', () => {
  const UI = 'shared/mk-plan/references/ui-design.md';
  const designItem = async (): Promise<string> => {
    const t = await read(UI);
    const m = /^## Design-system item[\s\S]*?(?=^## |(?![\s\S]))/m.exec(t);
    return m?.[0] ?? '';
  };

  it('AC4: the Design-system item points to mk-design-system for a missing file and for a build / add / tidy request', async () => {
    const t = await designItem();
    expect(t).toContain('mk-design-system');
    expect(t).toMatch(/missing/i);
    expect(t).toMatch(/build/i);
    expect(t).toMatch(/add/i);
    expect(t).toMatch(/tidy/i);
  });

  it('AC4: the Design-system item keeps the gate ② approval', async () => {
    expect(await designItem()).toMatch(/gate ②/);
  });

  it('AC4: dev mk-test keeps the raw-value check and adds the per-variant/state and gallery lines', async () => {
    const t = await read('agents/tester/skills/mk-test/SKILL.md');
    expect(t).toContain('a raw colour / size / spacing value outside the tokens in a changed UI file is a COST finding');
    expect(t).toMatch(/Components:/);
    expect(t).toMatch(/variant\s*\/\s*state/);
    expect(t).toMatch(/gallery/);
  });

  it('AC4: dev mk-test version is bumped past 1.8.0', async () => {
    const v = /^version:\s*(\d+)\.(\d+)\.(\d+)/m.exec(frontmatter(await read('agents/tester/skills/mk-test/SKILL.md')));
    expect(v, 'version').not.toBeNull();
    expect(`${v![1]}.${v![2]}.${v![3]}`).not.toBe('1.8.0');
  });
});

describe('AC6: README, changeset, shipped text', () => {
  it('AC6: README mentions images / values with /mk-feat and tidying, in at most 4 lines', async () => {
    const lines = (await read('README.md')).split('\n').filter((l) => /design system/i.test(l) || /(images?|hex)[^\n]*\/mk-feat|\/mk-feat[^\n]*(images?|hex)/i.test(l));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(4);
    const joined = lines.join('\n');
    expect(joined).toMatch(/\/mk-feat/);
    expect(joined).toMatch(/images?/i);
    expect(joined).toMatch(/tidy/i);
  });

  it('AC6: the README design-system lines have no internal ids', async () => {
    const t = (await read('README.md')).split('\n').filter((l) => /design system/i.test(l)).join('\n');
    expect(t).not.toBe('');
    expect(t).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });

  it('AC6: a patch changeset for maestrokit names the design system and has no internal ids', async () => {
    const t = await readFile(changesetPath('design-system.md'), 'utf8');
    expect(t).toMatch(/['"]?maestrokit['"]?:\s*patch/);
    expect(t).toMatch(/design system/i);
    expect(t).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });

  it('AC6: the skill text has no internal ids', async () => {
    expect(await read(SKILL)).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });

  it('AC6: the vibe copy is git-ignored like mk-stack-skill (written once in packages/dev/shared)', async () => {
    const t = await readFile(repoPath('.gitignore'), 'utf8');
    expect(t).toContain('/packages/vibe/shared/mk-design-system/');
  });
});
