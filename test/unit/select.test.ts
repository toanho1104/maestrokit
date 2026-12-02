import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCatalog } from '../../src/core/catalog.js';
import { selectInstall } from '../../src/core/select.js';
import { detectStack, loadStackProfiles } from '../../src/core/stack.js';
import { expectedInstall, librarySkillNames } from '../helpers/content.js';
import { REPO_ROOT } from '../helpers/temp.js';

type Manifest = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

async function select(manifest: Manifest | null) {
  const catalog = await loadCatalog(REPO_ROOT);
  const stack = detectStack(manifest, await loadStackProfiles(REPO_ROOT));
  return selectInstall(catalog, stack);
}
const noSlash = (t: string): string => t.replace(/\/$/, '');
const skillTargets = (names: readonly string[]): string[] => names.map((n) => `.claude/skills/${n}`);

async function expectedTargets(variant: string | null): Promise<string[]> {
  const e = await expectedInstall(variant);
  return [...e.commands, ...e.agents, ...e.rules, ...skillTargets(e.skills)].sort();
}

describe('selectInstall (BR4)', () => {
  it('AC1: bare RN → commands, agents, process skills and the bare stack skills from stack.yaml', async () => {
    const items = await select({ dependencies: { 'react-native': '0.81.0' } });
    expect(items.map((i) => noSlash(i.target)).sort()).toEqual(await expectedTargets('bare'));
  });

  it('AC2: Expo → bare set plus the expo extra and task skills from stack.yaml', async () => {
    const items = await select({ dependencies: { 'react-native': '0.81.0', expo: '~54.0.0' } });
    expect(items.map((i) => noSlash(i.target)).sort()).toEqual(await expectedTargets('expo'));
  });

  it.each([
    ['a Node project', { dependencies: { commander: '^14.0.0' } }],
    ['no package.json', null],
  ])('AC3/AC4: %s → common part only, no stack skills', async (_label, manifest) => {
    const items = await select(manifest);
    expect(items.map((i) => noSlash(i.target)).sort()).toEqual(await expectedTargets(null));
  });

  // Changed by install rules (BR4): rules/*.md are now installed to .claude/rules/ (kind `rule`); library skills still never are.
  it('AC4: selects every rules/*.md as kind `rule` → .claude/rules/<file>, for any stack', async () => {
    for (const manifest of [{ dependencies: { 'react-native': '0.81.0' } }, null]) {
      const items = await select(manifest);
      const rules = items.filter((i) => i.kind === 'rule');
      expect(rules.map((i) => i.target)).toEqual(['.claude/rules/mk-ask.md', '.claude/rules/mk-rules.md']);
      for (const r of rules) expect(path.basename(r.source)).toBe(path.posix.basename(r.target));
      expect(items.filter((i) => i.target.startsWith('.claude/rules/') && i.kind !== 'rule')).toEqual([]);
    }
  });

  it('AC1: never selects library skills, even when the library is a dependency', async () => {
    const items = await select({ dependencies: { 'react-native': '0.81.0', zustand: '^5.0.0', expo: '~54.0.0' } });
    const targets = items.map((i) => noSlash(i.target));
    for (const lib of await librarySkillNames()) expect(targets, lib).not.toContain(`.claude/skills/${lib}`);
  });

  it('AC14: items are sorted by target and targets are POSIX and project-relative', async () => {
    const items = await select({ dependencies: { 'react-native': '0.81.0', expo: '~54.0.0' } });
    const targets = items.map((i) => i.target);
    expect(targets).toEqual([...targets].sort());
    for (const t of targets) {
      expect(t, t).not.toContain('\\');
      expect(t.startsWith('.claude/'), t).toBe(true);
    }
  });

  it('AC1: kind matches the target folder', async () => {
    const items = await select({ dependencies: { 'react-native': '0.81.0' } });
    expect(items.some((i) => i.kind === 'rule')).toBe(true);
    for (const i of items) {
      const folder = i.target.split('/')[1];
      // Changed for install rules (TEST-DISPUTE D2): rules/*.md install to .claude/rules/ as kind rule (BR4).
      expect({ commands: 'command', agents: 'agent', skills: 'skill', rules: 'rule' }[folder ?? ''], i.target).toBe(i.kind);
    }
  });
});
