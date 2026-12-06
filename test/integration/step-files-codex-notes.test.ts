import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initAgents, type Agent } from '../helpers/codex.js';
import { sourceSkill } from '../helpers/content.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { STEP_SKILLS, stepTree, STEPS_REL } from '../helpers/steps.js';
import { removeDir, REPO_ROOT, sha256Hex } from '../helpers/temp.js';
import { readRecord, updateIn } from '../helpers/update.js';

// Step files without Codex notes when Codex is not installed (BR2, AC2, AC3).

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
  for (const dir of cleanup.splice(0)) await removeDir(dir);
});
async function project(): Promise<ProjectSetup> {
  const s = await setupProject('bare');
  cleanup.push(s.root);
  return s;
}
const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));
const text = (dir: string, rel: string): Promise<string> => readFile(abs(dir, rel), 'utf8');

/** The Codex notes of the step-skill sources: ` (`$mk-x` on Codex)` and `; `$…` on Codex`. */
const NOTE = /\(`\$mk-[a-z-]+` on Codex\)|; `\$…` on Codex/;
/** Step files whose source holds a Codex note (steps-relative). */
const NOTED = ['mk-clarify/SKILL.md', 'mk-debug/SKILL.md'] as const;

async function sourceText(stepRel: string): Promise<string> {
  const [name, ...rest] = stepRel.split('/');
  const src = await sourceSkill(name ?? '');
  return readFile(abs(REPO_ROOT, `${src.dir}/${rest.join('/')}`), 'utf8');
}

describe('step files without Codex → no Codex notes (AC2, BR2)', () => {
  it.each<[string, Agent[]]>([
    ['claude', ['claude']],
    ['cursor', ['cursor']],
    ['antigravity', ['antigravity']],
    ['claude + cursor', ['claude', 'cursor']],
  ])('AC2: --agent %s → no step file holds `on Codex` or `$mk-`; mk-clarify still recommends `/mk-fix`', async (_name, agents) => {
    const s = await project();
    await initAgents(s.projectDir, agents);
    const files = await stepTree(s.projectDir);
    for (const rel of NOTED) expect(files, rel).toContain(rel);
    for (const rel of files) {
      const t = await text(s.projectDir, `${STEPS_REL}/${rel}`);
      expect(t, rel).not.toContain('on Codex');
      expect(t, rel).not.toContain('$mk-');
    }
    const clarify = await text(s.projectDir, `${STEPS_REL}/mk-clarify/SKILL.md`);
    expect(clarify).toContain('recommend `/mk-fix`; the developer picks **switch** or **keep** building.');
    expect(clarify).toContain('(from `/mk-feat-notest`: `/mk-fix-notest`).');
  });

  it.each<[string, Agent[]]>([
    ['codex', ['codex']],
    ['both (claude + codex)', ['claude', 'codex']],
  ])('AC2: --agent %s → the step files keep the notes (byte copies of the sources)', async (_name, agents) => {
    const s = await project();
    await initAgents(s.projectDir, agents);
    for (const name of STEP_SKILLS) {
      for (const rel of (await sourceSkill(name)).files) {
        const r = `${name}/${rel}`;
        expect(await text(s.projectDir, `${STEPS_REL}/${r}`), r).toBe(await sourceText(r));
      }
    }
    for (const rel of NOTED) expect(NOTE.test(await text(s.projectDir, `${STEPS_REL}/${rel}`)), rel).toBe(true);
  });
});

describe('update rewrites step files that still have the notes (AC3, BR2)', () => {
  /** A Claude install as the previous version wrote it: noted step files = source bytes, recorded with that sha256. */
  async function previousInstall(): Promise<ProjectSetup> {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    const recordPath = abs(s.projectDir, '.maestrokit/install.json');
    const record = JSON.parse(await readFile(recordPath, 'utf8')) as { packageVersion: string; files: { path: string; sha256: string }[] };
    for (const rel of NOTED) {
      const source = await sourceText(rel);
      await writeFile(abs(s.projectDir, `${STEPS_REL}/${rel}`), source);
      const entry = record.files.find((f) => f.path === `${STEPS_REL}/${rel}`);
      if (entry === undefined) throw new Error(`no record entry for ${rel}`);
      entry.sha256 = sha256Hex(source);
    }
    record.packageVersion = '0.0.0-old';
    await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);
    return s;
  }

  it('AC3: untouched noted step files are rewritten without the notes, listed as updated, none kept as "changed by you"', async () => {
    const s = await previousInstall();
    const { result, out } = await updateIn(s.projectDir);
    expect(result.kept).toEqual([]);
    expect(out.stdout()).not.toContain('kept (you changed it)');
    for (const rel of NOTED) {
      expect(result.updated, rel).toContain(`${STEPS_REL}/${rel}`);
      const t = await text(s.projectDir, `${STEPS_REL}/${rel}`);
      expect(NOTE.exec(t)?.[0], rel).toBeUndefined();
      const entry = (await readRecord(s.projectDir)).files.find((f) => f.path === `${STEPS_REL}/${rel}`);
      expect(entry?.sha256, rel).toBe(sha256Hex(t));
    }
  });

  it('AC3: init without Codex records the sha256 of the written (stripped) step files', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    const recorded = (await readRecord(s.projectDir)).files;
    for (const rel of NOTED) {
      const entry = recorded.find((f) => f.path === `${STEPS_REL}/${rel}`);
      expect(entry?.sha256, rel).toBe(sha256Hex(await readFile(abs(s.projectDir, `${STEPS_REL}/${rel}`))));
    }
  });

  it('AC3: a second update → up to date (the stripped files match the record)', async () => {
    const s = await previousInstall();
    await updateIn(s.projectDir);
    const { result } = await updateIn(s.projectDir);
    expect(result.upToDate).toBe(true);
    expect(result.updated).toEqual([]);
  });

  it('AC3: a fresh Claude install → update is up to date (no step file rewritten again)', async () => {
    const s = await project();
    await initAgents(s.projectDir, ['claude']);
    const { result } = await updateIn(s.projectDir);
    expect(result.upToDate).toBe(true);
    expect(result.kept).toEqual([]);
  });
});
