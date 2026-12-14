import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execa } from 'execa';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { stripCodexNotes } from '@maestrokit/core/codex.js';
import { initAgents } from './helpers/codex.js';
import { initIn, setupProject, type ProjectSetup } from './helpers/project.js';
import { repoPath } from './helpers/repo-root.js';
import { exists, makeTempDir, removeDir } from './helpers/temp.js';
import { uninstallIn, updateIn } from './helpers/update.js';
import { HAS_VIBE, runVibe, VIBE_ROOT } from './vibe/helpers.js';

// mk-doc: project documents for people (technical + plain words) — the skill, the style guide, the installs, the READMEs (AC1–AC8).
// Content checks use key-word regexes, so the wording can change; the shape (sections, line cap, pairs) is what is pinned.
let savedCeiling: string | undefined;
beforeAll(() => {
  savedCeiling = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = realpathSync(os.tmpdir());
});
afterAll(() => {
  if (savedCeiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
  else process.env.GIT_CEILING_DIRECTORIES = savedCeiling;
});
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<ProjectSetup> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  return s;
}
const read = async (p: string): Promise<string> => (await readFile(p, 'utf8')).replace(/\r\n/g, '\n');
const SKILL = repoPath('packages/dev/shared/mk-doc/SKILL.md');
const STYLE = repoPath('packages/dev/shared/mk-doc/references/style.md');
const COMMAND = repoPath('packages/dev/commands/mk-doc.md');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));

describe('AC1: the skill and its style guide exist', () => {
  it('AC1: SKILL.md has role front matter (kind role, tier 1, version at least 1.0.0) and is at most 80 lines', async () => {
    const t = await read(SKILL);
    const fm = frontmatter(t);
    expect(fm).toMatch(/^name:\s*mk-doc\s*$/m);
    expect(fm).toMatch(/^kind:\s*role\s*$/m);
    expect(fm).toMatch(/^tier:\s*1\s*$/m);
    expect((/^version:\s*(\d+)\./m.exec(fm)?.[1] ?? '0') >= '1', 'major version at least 1').toBe(true);
    expect(t.replace(/\n$/, '').split('\n').length).toBeLessThanOrEqual(80);
  });

  it('AC1: references/style.md exists and is not empty', async () => {
    expect((await read(STYLE)).trim().length).toBeGreaterThan(200);
  });

  it('AC1: npm run check:skills passes', async () => {
    const r = await execa('npm', ['run', 'check:skills'], { cwd: repoPath('.'), reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, String(r.stderr).slice(-300)).toBe(0);
  });
});

describe('AC2: sources', () => {
  it('AC2: reads the knowledge tree first (index, structure.md, Shared, module notes), then decisions / notes / README / manifests', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/knowledge/i);
    expect(t).toMatch(/index/i);
    expect(t).toMatch(/structure\.md/);
    expect(t).toMatch(/shared/i);
    expect(t).toMatch(/module/i);
    expect(t).toMatch(/decisions?/i);
    expect(t).toMatch(/README/);
    expect(t).toMatch(/manifests?|package\.json|pubspec/i);
  });

  it('AC2: never the whole code; a missing fact is one targeted read, else the "To confirm" list; nothing invented', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/never[^.\n]*(whole|all|entire)[^.\n]*code|not[^.\n]*(whole|entire) code|(whole|entire) code[^.\n]*never/i);
    expect(t).toMatch(/one targeted read|targeted read/i);
    expect(t).toContain('To confirm');
    expect(t).toMatch(/(never|not|nothing)[^.\n]*invent|invent[^.\n]*(never|nothing)/i);
  });
});

describe('AC3: output', () => {
  it('AC3: writes docs/technical.md and docs/overview.md in the user\'s language, updated in place', async () => {
    const t = await read(SKILL);
    expect(t).toContain('docs/technical.md');
    expect(t).toContain('docs/overview.md');
    expect(t).toMatch(/user'?s language|language of the user|chat language|reader'?s language/i);
    expect(t).toMatch(/in place|update[sd]? (the )?(existing|file)|already exist/i);
  });

  it('AC3: the technical file covers purpose, stack, structure (modules table), run and test (config.yml), key decisions, user roles', async () => {
    const t = await read(SKILL);
    for (const re of [/purpose/i, /stack/i, /structure/i, /modules? table|table of modules|modules.*table/i, /config\.yml/, /decisions?/i, /roles?/i]) expect(t, String(re)).toMatch(re);
  });

  it('AC3: the overview covers what it does, who it is for, what each kind of user can do, everyday words with a short glossary, done and planned', async () => {
    const t = await read(SKILL);
    for (const re of [/what (the app|it) does/i, /who (it|the app) is for/i, /each (kind|type) of user|per (kind|type|role)/i, /everyday words|plain words|ordinary words/i, /glossary/i, /planned/i, /done/i]) expect(t, String(re)).toMatch(re);
  });
});

describe('AC4: header with the sha, update by module', () => {
  it('AC4: each file starts with a header line naming the short sha and its sources', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/header/i);
    expect(t).toMatch(/short sha|sha/i);
    expect(t).toMatch(/sources?/i);
    expect(t).toMatch(/(first|top|start)[^.\n]*(line|header)|header[^.\n]*(first|top|start)/i);
  });

  it('AC4: an update compares the sha with git, rewrites only the changed modules\' sections and keeps the others byte-identical', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/git (diff|log)|compare[^.\n]*git|git[^.\n]*compare/i);
    expect(t).toMatch(/only[^.\n]*(section|module)[^.\n]*chang|chang[^.\n]*module[^.\n]*only|only the sections/i);
    expect(t).toMatch(/byte-identical|byte for byte|unchanged|untouched/i);
  });
});

describe('AC5: references/style.md', () => {
  it('AC5: names the rules (concrete facts and numbers, short sentences, no filler opening, no buzzwords, no emoji headings, no closing recap, bullets only for real lists)', async () => {
    const t = await read(STYLE);
    for (const re of [/concrete/i, /numbers?|figures?/i, /short sentences?/i, /filler|opening/i, /buzzwords?/i, /emoji/i, /recap|summary at the end|closing/i, /bullets?/i]) expect(t, String(re)).toMatch(re);
  });

  it('AC5: at least 3 before / after pairs', async () => {
    const t = await read(STYLE);
    const before = t.match(/^\W*(before|bad|instead of)\b/gim) ?? [];
    const after = t.match(/^\W*(after|good|write)\b/gim) ?? [];
    expect(before.length, 'before lines').toBeGreaterThanOrEqual(3);
    expect(after.length, 'after lines').toBeGreaterThanOrEqual(3);
  });

  it('AC5: the rules are language-neutral — follow the reader\'s language', async () => {
    expect(await read(STYLE)).toMatch(/language[- ]neutral|any language|reader'?s language|language of the reader|user'?s language/i);
  });
});

describe('AC7: never inside a run, no tester, the report', () => {
  it('AC7: never runs inside a feature or a part, uses no tester', async () => {
    const t = await read(SKILL);
    expect(t).toMatch(/never[^.\n]*(inside|during|within|in)[^.\n]*(feature|part|run)|(not|only)[^.\n]*outside[^.\n]*(feature|part|run)/i);
    expect(t).toMatch(/no tester|without (a |the )?tester|not (use|call)[^.\n]*tester|tester[^.\n]*(not|never)/i);
  });

  it('AC7: the report lists the two files, the "To confirm" items and the minutes it took', async () => {
    const t = await read(SKILL);
    const i = t.search(/^#+ .*report/im);
    expect(i, 'a report section').toBeGreaterThan(-1);
    const s = t.slice(i);
    expect(s).toMatch(/technical\.md/);
    expect(s).toMatch(/overview\.md/);
    expect(s).toContain('To confirm');
    expect(s).toMatch(/minutes?/i);
  });
});

describe('AC6: dev command and installs', () => {
  it('AC6: packages/dev/commands/mk-doc.md runs the skill', async () => {
    const t = await read(COMMAND);
    expect(frontmatter(t)).toMatch(/^description:\s*\S/m);
    expect(t).toContain('.maestrokit/steps/mk-doc/SKILL.md');
  });

  it('AC6: dev init installs the command and the step skill (with references/style.md) equal to the package files; install.json lists them', async () => {
    const s = await project();
    await initIn(s.projectDir);
    expect(await read(abs(s.projectDir, '.claude/commands/mk-doc.md'))).toBe(await read(COMMAND));
    // Changed for the Codex form of the learn command: an install without Codex drops the Codex notes of the source.
    expect(await read(abs(s.projectDir, '.maestrokit/steps/mk-doc/SKILL.md'))).toBe(stripCodexNotes(await read(SKILL)));
    expect(await read(abs(s.projectDir, '.maestrokit/steps/mk-doc/references/style.md'))).toBe(await read(STYLE));
    const record = JSON.parse(await read(abs(s.projectDir, '.maestrokit/install.json'))) as { files: Array<{ path: string }> };
    expect(record.files.map((f) => f.path)).toEqual(expect.arrayContaining(['.claude/commands/mk-doc.md', '.maestrokit/steps/mk-doc/SKILL.md']));
  });

  it('AC6: update keeps an unchanged install of the command and the step; uninstall removes both', async () => {
    const s = await project();
    await initIn(s.projectDir);
    await updateIn(s.projectDir);
    for (const rel of ['.claude/commands/mk-doc.md', '.maestrokit/steps/mk-doc/SKILL.md']) expect(await exists(abs(s.projectDir, rel)), `${rel} after update`).toBe(true);
    await uninstallIn(s.projectDir, { yes: true });
    for (const rel of ['.claude/commands/mk-doc.md', '.maestrokit/steps/mk-doc/SKILL.md', '.maestrokit/steps/mk-doc/references/style.md']) expect(await exists(abs(s.projectDir, rel)), `${rel} after uninstall`).toBe(false);
  });

  it.each([
    ['codex', '.agents/skills/mk-doc/SKILL.md'],
    ['antigravity', '.agents/skills/mk-doc/SKILL.md'],
    ['cursor', '.cursor/skills/mk-doc/SKILL.md'],
  ] as const)('AC6: %s init lists mk-doc as a skill like the other commands', async (agent, rel) => {
    const s = await project();
    await initAgents(s.projectDir, [agent]);
    expect(await exists(abs(s.projectDir, rel)), rel).toBe(true);
    expect(await exists(abs(s.projectDir, '.maestrokit/steps/mk-doc/SKILL.md'))).toBe(true);
  });
});

describe.skipIf(!HAS_VIBE)('AC6: vibe edition', () => {
  it('AC6: shared-content.json ships shared/mk-doc and the package copy equals the dev file', async () => {
    const list = JSON.parse(await read(path.join(VIBE_ROOT, 'shared-content.json'))) as string[];
    expect(list.map((p) => p.replace(/\/+$/, ''))).toContain('shared/mk-doc');
    expect(await read(path.join(VIBE_ROOT, 'shared', 'mk-doc', 'SKILL.md'))).toBe(await read(SKILL));
  });

  it('AC6: vibe init installs .maestrokit/steps/mk-doc/SKILL.md equal to the package file', async () => {
    const s = await project();
    const home = await makeTempDir('mk-home-');
    cleanup.push(home);
    const r = await runVibe(['init', '--learn', 'skip'], s.projectDir, { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await read(abs(s.projectDir, '.maestrokit/steps/mk-doc/SKILL.md'))).toBe(stripCodexNotes(await read(path.join(VIBE_ROOT, 'shared', 'mk-doc', 'SKILL.md'))));
  });

  it('AC6: mk-assist follows mk-doc when the user asks for project documentation, and stays at most 5200 bytes (assist split AC6; was 85 lines)', async () => {
    const t = await read(path.join(VIBE_ROOT, 'shared', 'mk-assist', 'SKILL.md'));
    expect(t).toContain('.maestrokit/steps/mk-doc/SKILL.md');
    expect(t).toMatch(/documentation|document the (project|app)|explain the (whole )?(project|app)/i);
    expect(Buffer.byteLength(t, 'utf8')).toBeLessThanOrEqual(5200);
  });
});

describe('AC7: the flows are unchanged by mk-doc', () => {
  it('AC7: mk-feat, mk-feat-fast and the vibe run do not call mk-doc', async () => {
    for (const rel of ['packages/dev/commands/mk-feat.md', 'packages/dev/commands/mk-feat-fast.md', 'packages/dev/commands/mk-fix.md', 'packages/dev/commands/mk-fix-fast.md']) {
      expect(await read(repoPath(rel)), rel).not.toMatch(/mk-doc/);
    }
  });
});

describe('AC8: READMEs and changeset', () => {
  it('AC8: packages/dev/README.md names /mk-doc in the commands table, the installed-files list and the Codex, Antigravity and Cursor lines', async () => {
    const t = await read(repoPath('packages/dev/README.md'));
    const lines = t.split('\n');
    expect(lines.some((l) => l.startsWith('|') && l.includes('`/mk-doc')), 'commands table row').toBe(true);
    expect(lines.some((l) => /^- `\.claude\/commands\/`/.test(l) && l.includes('mk-doc.md')), 'installed files list').toBe(true);
    expect(lines.some((l) => /The flows are Codex skills/.test(l) && l.includes('$mk-doc')), 'Codex line').toBe(true);
    expect(lines.some((l) => /The flows are Antigravity skills/.test(l) && l.includes('/mk-doc')), 'Antigravity line').toBe(true);
    expect(lines.some((l) => /The flows are Cursor skills/.test(l) && l.includes('/mk-doc')), 'Cursor line').toBe(true);
  });

  it('AC8: packages/vibe/README.md names the ask for project documentation in one line', async () => {
    const t = await read(path.join(VIBE_ROOT, 'README.md'));
    expect(t.split('\n').some((l) => /document(ation)?/i.test(l) && /(technical|overview|people|ask|say)/i.test(l) && /project|app/i.test(l))).toBe(true);
  });

  it('AC8: one changeset for maestrokit and maestrokit-vibe, minor, plain text without internal IDs', async () => {
    // Released: the changeset moves from .changeset/ to .changeset/pre/.
    const pending = repoPath('.changeset/mk-doc.md');
    const f = (await exists(pending)) ? pending : repoPath('.changeset/pre/mk-doc.md');
    expect(await exists(f), '.changeset/mk-doc.md (or under pre/)').toBe(true);
    const t = await read(f);
    const fm = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(t);
    expect(fm?.[1]).toMatch(/^"maestrokit":\s*minor\s*$/m);
    expect(fm?.[1]).toMatch(/^"maestrokit-vibe":\s*minor\s*$/m);
    const body = fm?.[2] ?? '';
    expect(body.trim().length).toBeGreaterThan(20);
    expect(body).toMatch(/document/i);
    expect(body).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
