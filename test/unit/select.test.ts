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
  return [...e.commands, ...e.agents, ...skillTargets(e.skills)].sort();
}

describe('selectInstall (BR4, P2, P3)', () => {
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

  it('AC1: never selects rules/ or library skills, even when the library is a dependency', async () => {
    const items = await select({ dependencies: { 'react-native': '0.81.0', zustand: '^5.0.0', expo: '~54.0.0' } });
    const targets = items.map((i) => noSlash(i.target));
    expect(targets.filter((t) => t.startsWith('.claude/rules'))).toEqual([]);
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
    for (const i of items) {
      const folder = i.target.split('/')[1];
      expect({ commands: 'command', agents: 'agent', skills: 'skill' }[folder ?? ''], i.target).toBe(i.kind);
    }
  });
});
