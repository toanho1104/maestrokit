// Stack skill options: the `mk-stack-skill` step skill, the learn commands, the README section and the changeset (content checks by keywords).
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { readmePart } from '../helpers/readme.js';
import { changesetPath, fileAt } from '../helpers/repo-root.js';

const read = async (rel: string): Promise<string> => (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const lineCount = (t: string): number => t.replace(/\n$/, '').split('\n').length;

describe('AC2: mk-stack-skill', () => {
  it('AC2: has frontmatter name + version and is at most 50 lines', async () => {
    const t = await read('shared/mk-stack-skill/SKILL.md');
    expect(frontmatter(t)).toMatch(/^name: mk-stack-skill$/m);
    expect(frontmatter(t)).toMatch(/^version: \d+\.\d+\.\d+$/m);
    expect(lineCount(t)).toBeLessThanOrEqual(50);
  });

  it('AC2: reads the current official docs (URLs written down) and only the project manifest, lint / format config and 2–3 typical files', async () => {
    const t = (await read('shared/mk-stack-skill/SKILL.md')).toLowerCase();
    expect(t).toMatch(/official docs?/);
    expect(t).toMatch(/url/);
    expect(t).toMatch(/manifest/);
    expect(t).toMatch(/lint/);
    expect(t).toMatch(/format/);
    expect(t).toMatch(/2[–-]3 typical files/);
  });

  it('AC2: writes <lang>-core and <lang>-testing, each at most 40 lines, frontmatter name / description / version 0.1.0', async () => {
    const t = await read('shared/mk-stack-skill/SKILL.md');
    expect(t).toContain('<lang>-core/SKILL.md');
    expect(t).toContain('<lang>-testing/SKILL.md');
    expect(t).toMatch(/40 lines/);
    expect(t).toMatch(/name/);
    expect(t).toMatch(/description/);
    expect(t).toContain('0.1.0');
  });

  it('AC2: the first body line marker names the sources', async () => {
    const t = await read('shared/mk-stack-skill/SKILL.md');
    expect(t).toContain('<!-- project-made by maestrokit — sources: <urls> -->');
  });

  it('AC2: never invents an API (leave it out when unsure) and never overwrites an existing skill', async () => {
    const t = (await read('shared/mk-stack-skill/SKILL.md')).toLowerCase();
    expect(t).toMatch(/never invent/);
    expect(t).toMatch(/unsure/);
    expect(t).toMatch(/never overwrite/);
  });
});

describe('AC3: dev learn commands', () => {
  it.each(['commands/mk-learn-shallow.md', 'commands/mk-learn-deep.md'])('AC3: %s runs detect --json in step 1 and offers the three options at the gate', async (rel) => {
    const t = await read(rel);
    expect(t).toContain('npx maestrokit detect --json');
    expect(t).toMatch(/uncovered/);
    expect(t).toContain('Stack skill —');
    expect(t).toMatch(/\(1\) skip \(not recommended\)/);
    expect(t).toMatch(/\(2\) write <lang>-core \+ <lang>-testing \(recommended, default\)/);
    expect(t).toMatch(/\(3\) outside skill/);
  });

  it.each(['commands/mk-learn-shallow.md', 'commands/mk-learn-deep.md'])('AC3: %s follows mk-stack-skill on option 2 and reports the files or the choice', async (rel) => {
    const t = await read(rel);
    expect(t).toContain('mk-stack-skill');
    expect(t).toMatch(/report[^\n]*(files written|choice)|(files written|choice)[^\n]*report/i);
  });
});

describe('AC6: README and changeset', () => {
  it('AC6: the section "Your own skills and other stacks" names the three options and the default', async () => {
    const part = readmePart(await read('README.md'), 'Your own skills and other stacks');
    expect(part).not.toBe('');
    expect(part).toMatch(/skip/i);
    expect(part).toMatch(/default|recommended/i);
    expect(part).toMatch(/-core/);
    expect(part).toMatch(/-testing/);
    expect(part).toMatch(/outside|your own|add (a|your)/i);
    const rows = part.split('\n').filter((l) => /skip|recommended|default/i.test(l));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(4);
  });

  it('AC6: the README option text has no internal ids', async () => {
    expect(readmePart(await read('README.md'), 'Your own skills and other stacks')).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });

  it('AC6: a patch changeset for maestrokit says it plainly', async () => {
    const t = await readFile(changesetPath('stack-skill-options.md'), 'utf8');
    expect(t).toMatch(/['"]?maestrokit['"]?:\s*patch/);
    expect(t).toMatch(/core/);
    expect(t).toMatch(/testing/);
    expect(t).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
