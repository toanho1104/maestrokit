import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCatalog } from '@maestrokit/core/catalog.js';
import { selectInstall } from '@maestrokit/core/select.js';
import { expectedInstall, librarySkillNames } from '../helpers/content.js';
import { REPO_ROOT } from '../helpers/temp.js';

// Changed for git-required init (stack profiles removed): `selectInstall(catalog, extraSkills)` — no stack argument; the skills are the record /
// added stack skills only. The stack-profile cases (bare / Expo skills from stack.yaml) were removed with the profiles.

async function select(extraSkills: readonly string[] = []) {
  return selectInstall(await loadCatalog(REPO_ROOT), extraSkills);
}
const noSlash = (t: string): string => t.replace(/\/$/, '');
const skillTargets = (names: readonly string[]): string[] => names.map((n) => `.claude/skills/${n}`);

async function expectedTargets(skills: readonly string[] = []): Promise<string[]> {
  const e = await expectedInstall();
  return [...e.commands, ...e.agents, ...e.rules, ...skillTargets([...e.skills, ...skills])].sort();
}

describe('selectInstall (BR4)', () => {
  // Changed for step skills out (BR1): process skills are step files, not install items.
  it('git-required init BR2: no extra skills → commands, agents and rules only (no stack skill, no process skill)', async () => {
    const items = await select();
    expect(items.map((i) => noSlash(i.target)).sort()).toEqual(await expectedTargets());
  });

  it('git-required init BR5: extra stack skills → added as .claude/skills/<name>; unknown and process names dropped', async () => {
    const items = await select(['rn-core', 'ts-core', 'no-such-skill', 'mk-plan']);
    expect(items.map((i) => noSlash(i.target)).sort()).toEqual(await expectedTargets(['rn-core', 'ts-core']));
  });

  // Changed by install rules (BR4): rules/*.md are now installed to .claude/rules/ (kind `rule`); library skills still never are.
  it('AC4: selects every rules/*.md as kind `rule` → .claude/rules/<file>', async () => {
    const items = await select(['rn-core']);
    const rules = items.filter((i) => i.kind === 'rule');
    expect(rules.map((i) => i.target)).toEqual(['.claude/rules/mk-ask.md', '.claude/rules/mk-rules.md']);
    for (const r of rules) expect(path.basename(r.source)).toBe(path.posix.basename(r.target));
    expect(items.filter((i) => i.target.startsWith('.claude/rules/') && i.kind !== 'rule')).toEqual([]);
  });

  it('AC1: never selects library skills, even when named', async () => {
    const libs = await librarySkillNames();
    const targets = (await select(libs)).map((i) => noSlash(i.target));
    for (const lib of libs) expect(targets, lib).not.toContain(`.claude/skills/${lib}`);
  });

  it('AC14: items are sorted by target and targets are POSIX and project-relative', async () => {
    const targets = (await select(['ts-core', 'expo-core', 'rn-core'])).map((i) => i.target);
    expect(targets).toEqual([...targets].sort());
    for (const t of targets) {
      expect(t, t).not.toContain('\\');
      expect(t.startsWith('.claude/'), t).toBe(true);
    }
  });

  it('AC1: kind matches the target folder', async () => {
    const items = await select(['rn-core']);
    expect(items.some((i) => i.kind === 'rule')).toBe(true);
    for (const i of items) {
      const folder = i.target.split('/')[1];
      // Changed for install rules (TEST-DISPUTE D2): rules/*.md install to .claude/rules/ as kind rule (BR4).
      expect({ commands: 'command', agents: 'agent', skills: 'skill', rules: 'rule' }[folder ?? ''], i.target).toBe(i.kind);
    }
  });
});
