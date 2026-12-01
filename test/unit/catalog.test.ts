import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '../../src/core/catalog.js';
import { MaestroError } from '../../src/core/errors.js';
import {
  processSkillNames, sourceCommandFiles, sourceRoleFiles, stackSkillNames,
} from '../helpers/content.js';
import { makeTempDir, removeDir, REPO_ROOT, writeText } from '../helpers/temp.js';

describe('loadCatalog on the repo content (P2)', () => {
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

  it('AC1/AC2: every stack skill named in stack.yaml (bare and expo) resolves by name', async () => {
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

  it('P2: a duplicate skill name → PACKAGE_CONTENT_INVALID', async () => {
    const content = await tree({ ...base, 'shared/alpha/SKILL.md': skill('alpha') });
    await expect(loadCatalog(content)).rejects.toSatisfy(
      (e: unknown) => e instanceof MaestroError && e.code === 'PACKAGE_CONTENT_INVALID',
    );
  });
});
