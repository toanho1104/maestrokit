import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '@maestrokit/core/catalog.js';
import { MaestroError } from '@maestrokit/core/errors.js';
import {
  processSkillNames, sourceCommandFiles, sourceRoleFiles, stackSkillNames,
} from '../helpers/content.js';
import { makeTempDir, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';

describe('loadCatalog on the repo content', () => {
  it('AC1: finds every commands/mk-*.md and agents/*/mk-*.md', async () => {
    const catalog = await loadCatalog(REPO_ROOT);
    expect(catalog.commands).toHaveLength((await sourceCommandFiles()).length);
    expect(catalog.agents).toHaveLength((await sourceRoleFiles()).length);
  });

  it('AC1: process skills = agents/*/skills/* and shared/* dirs with a SKILL.md', async () => {
    const catalog = await loadCatalog(REPO_ROOT);
    expect(catalog.processSkills).toHaveLength((await processSkillNames()).length);
    for (const name of await processSkillNames()) expect(catalog.skillsByName.has(name), name).toBe(true);
  });

  // Changed for git-required init (BR5): the names come from the legacy profile (fixtures/legacy/); update keeps these skills.
  it('AC1/AC2: every stack skill an old RN install held (bare and expo) resolves by name', async () => {
    const catalog = await loadCatalog(REPO_ROOT);
    for (const name of [...(await stackSkillNames('bare')), ...(await stackSkillNames('expo'))]) {
      expect(catalog.skillsByName.has(name), name).toBe(true);
    }
  });
});

describe('loadCatalog on a small content tree', () => {
  let root: string;
  afterEach(async () => {
    await removeDir(root);
  });
  const skill = (name: string): string =>
    `---\nname: ${name}\ndescription: d\nkind: role\ntier: 1\nversion: 1.0.0\n---\n# ${name}\n`;

  async function tree(files: Record<string, string>): Promise<string> {
    root = await makeTempDir('mk-content-');
    for (const [rel, text] of Object.entries(files)) await writeText(path.join(root, ...rel.split('/')), text);
    return root;
  }
  const base = {
    'commands/mk-a.md': '# a\n',
    'commands/README.md': 'not a command\n',
    'agents/x/mk-x.md': '# x\n',
    'agents/x/notes.md': 'not an agent\n',
    'agents/x/skills/alpha/SKILL.md': skill('alpha'),
    'agents/x/skills/alpha/references/r.md': 'r\n',
    'shared/beta/SKILL.md': skill('beta'),
    'shared/not-a-skill/README.md': 'no SKILL.md here\n',
  };

  it('AC1: picks only mk-*.md files and dirs that hold a SKILL.md', async () => {
    const catalog = await loadCatalog(await tree(base));
    expect(catalog.commands).toHaveLength(1);
    expect(catalog.agents).toHaveLength(1);
    expect(catalog.processSkills).toHaveLength(2);
    expect([...catalog.skillsByName.keys()].sort()).toEqual(['alpha', 'beta']);
  });

  it('a duplicate skill name → PACKAGE_CONTENT_INVALID', async () => {
    const content = await tree({ ...base, 'shared/alpha/SKILL.md': skill('alpha') });
    await expect(loadCatalog(content)).rejects.toSatisfy(
      (e: unknown) => e instanceof MaestroError && e.code === 'PACKAGE_CONTENT_INVALID',
    );
  });
});

describe('loadCatalog rules (install rules BR4)', () => {
  let root: string | undefined;
  afterEach(async () => {
    if (root !== undefined) await removeDir(root);
    root = undefined;
  });

  it('AC4: repo content → rules are rules/mk-ask.md and rules/mk-rules.md, sorted', async () => {
    const catalog = await loadCatalog(REPO_ROOT);
    expect(catalog.rules.map((r) => r.rel)).toEqual(['rules/mk-ask.md', 'rules/mk-rules.md']);
    for (const r of catalog.rules) expect(r.source).toBe(path.join(REPO_ROOT, ...r.rel.split('/')));
  });

  it('AC4: only top-level rules/*.md; other files and subfolders are ignored; a rule is not a skill', async () => {
    root = await makeTempDir('mk-content-');
    for (const [rel, text] of Object.entries({
      'rules/zeta.md': '# z\n',
      'rules/alpha.md': '---\npaths: ["x/**"]\n---\n# a\n',
      'rules/notes.txt': 'not a rule\n',
      'rules/sub/deep.md': '# deep\n',
    })) {
      await writeText(path.join(root, ...rel.split('/')), text);
    }
    const catalog = await loadCatalog(root);
    expect(catalog.rules.map((r) => r.rel)).toEqual(['rules/alpha.md', 'rules/zeta.md']);
    expect(catalog.processSkills).toEqual([]);
    expect([...catalog.skillsByName.keys()]).toEqual([]);
  });

  it('AC4: no rules/ folder → no rules', async () => {
    root = await makeTempDir('mk-content-');
    await writeText(path.join(root, 'commands', 'mk-a.md'), '# a\n');
    expect((await loadCatalog(root)).rules).toEqual([]);
  });
});
