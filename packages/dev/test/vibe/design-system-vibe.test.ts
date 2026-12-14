import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupProject } from '../helpers/setup.js';
import { exists, makeTempDir, removeDir } from '../helpers/temp.js';
import { assistAll } from './assist-text.js';
import { HAS_VIBE, runDev, runVibe, VIBE_ROOT } from './helpers.js';

// Design system in code, vibe edition: the mk-design-system copy, mk-assist and mk-test lines, and the installed step in both editions.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const text = async (rel: string): Promise<string> => (await readFile(path.join(VIBE_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const version = (t: string): string => /^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '';
const STEP = '.maestrokit/steps/mk-design-system/SKILL.md';

describe.skipIf(!HAS_VIBE)('AC1: mk-design-system in the vibe edition', () => {
  it('AC1: the vibe package holds the same text as the dev package', async () => {
    const vibe = await text('shared/mk-design-system/SKILL.md');
    const dev = await readFile(path.join(VIBE_ROOT, '..', 'dev', 'shared', 'mk-design-system', 'SKILL.md'), 'utf8');
    expect(vibe).toBe(dev.replace(/\r\n/g, '\n'));
  });

  it('AC1: shared-content.json lists the folder', async () => {
    const list = JSON.parse(await readFile(path.join(VIBE_ROOT, 'shared-content.json'), 'utf8')) as string[];
    expect(list.map((p) => p.replace(/\/+$/, ''))).toContain('shared/mk-design-system');
    expect(existsSync(path.join(VIBE_ROOT, 'shared', 'mk-design-system', 'SKILL.md'))).toBe(true);
  });

  it('AC1: vibe init installs the step to .maestrokit/steps/', async () => {
    const s = await setupProject('bare');
    const home = await makeTempDir('mk-home-');
    cleanup.push(s.root, home);
    const r = await runVibe(['init'], s.projectDir, { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, ...STEP.split('/')))).toBe(true);
  });
});

describe('AC1: mk-design-system in the dev edition', () => {
  it('AC1: dev init installs the step to .maestrokit/steps/', async () => {
    const s = await setupProject('bare');
    const home = await makeTempDir('mk-home-');
    cleanup.push(s.root, home);
    const r = await runDev(['init', '--learn', 'skip'], s.projectDir, { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(path.join(s.projectDir, ...STEP.split('/')))).toBe(true);
  });
});

describe.skipIf(!HAS_VIBE)('AC5: vibe mk-assist and mk-test', () => {
  const ASSIST = 'shared/mk-assist/SKILL.md';
  const TEST = 'agents/tester/skills/mk-test/SKILL.md';

  it('AC5: mk-assist sends images / colours / fonts as the look of the app, or a tidy request, to a part that follows mk-design-system', () => {
    const t = assistAll(); // the skill and its references
    expect(t).toContain('mk-design-system');
    expect(t).toMatch(/images?/i);
    expect(t).toMatch(/colou?rs?/i);
    expect(t).toMatch(/fonts?/i);
    expect(t).toMatch(/tidy/i);
  });

  it('AC5: the first UI part of a new app without design-system.md starts with the new mode (plain style question if no reference)', () => {
    const t = assistAll();
    expect(t).toMatch(/first UI part/i);
    expect(t).toContain('design-system.md');
    expect(t).toMatch(/\*\*new\*\*|new mode/i);
    expect(t).toMatch(/style question/i);
  });

  it('AC5: the report tells how to open the gallery', () => {
    expect(assistAll()).toMatch(/gallery/i);
  });

  it('AC5: mk-assist version is bumped', async () => {
    expect(version(await text(ASSIST))).not.toBe('1.3.0');
  });

  it('AC5: vibe mk-test gains the raw-value check (COST finding) and keeps the token wording', async () => {
    const t = await text(TEST);
    expect(t).toMatch(/raw colou?r \/ size \/ spacing value outside the tokens in a changed UI file/);
    expect(t).toMatch(/COST/);
  });

  it('AC5: vibe mk-test gains the component checks: a test per variant / state, the gallery renders', async () => {
    const t = await text(TEST);
    expect(t).toMatch(/Components:/);
    expect(t).toMatch(/variant\s*\/\s*state/);
    expect(t).toMatch(/gallery/);
  });

  it('AC5: vibe mk-test version is bumped past 1.0.0', async () => {
    expect(version(await text(TEST))).not.toBe('1.0.0');
  });
});
