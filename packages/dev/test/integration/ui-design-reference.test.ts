import { realpathSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initAgents, type Agent } from '../helpers/codex.js';
import { setupProject, type ProjectSetup } from '../helpers/project.js';
import { STEPS_REL } from '../helpers/steps.js';
import { exists, removeDir, REPO_ROOT, sha256Hex } from '../helpers/temp.js';
import { readRecord, updateIn } from '../helpers/update.js';

// UI design in the Architect step (AC10): `references/ui-design.md` is installed with the mk-plan step for every agent,
// and `update` adds it to an install made before the file existed.

const SOURCE_REL = 'shared/mk-plan/references/ui-design.md';
const INSTALLED_REL = `${STEPS_REL}/mk-plan/references/ui-design.md`;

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

/** Asserts the installed reference is a byte copy of the source and recorded with its sha256. */
async function expectInstalled(projectDir: string): Promise<void> {
  expect(await exists(abs(projectDir, INSTALLED_REL)), `${INSTALLED_REL} is not installed`).toBe(true);
  const installed = await readFile(abs(projectDir, INSTALLED_REL));
  expect(installed.equals(await readFile(abs(REPO_ROOT, SOURCE_REL))), 'not a byte copy of the source').toBe(true);
  const entry = (await readRecord(projectDir)).files.find((f) => f.path === INSTALLED_REL);
  expect(entry, `${INSTALLED_REL} is not in install.json`).toBeDefined();
  expect(entry?.sha256).toBe(sha256Hex(installed));
}

/** Turns a fresh install into one made before the reference existed: file gone, not recorded, older package version. */
async function asInstallWithoutReference(projectDir: string): Promise<void> {
  await rm(abs(projectDir, INSTALLED_REL), { force: true });
  const recordPath = abs(projectDir, '.maestrokit/install.json');
  const record = JSON.parse(await readFile(recordPath, 'utf8')) as { packageVersion: string; files: { path: string }[] };
  record.files = record.files.filter((f) => f.path !== INSTALLED_REL);
  record.packageVersion = '0.0.0-old';
  await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);
}

describe('init installs references/ui-design.md with the mk-plan step (AC10)', () => {
  it.each<[string, readonly Agent[]]>([
    ['Claude Code', ['claude']],
    ['Codex', ['codex']],
    ['Antigravity', ['antigravity']],
    ['Cursor', ['cursor']],
  ])('AC10: %s → .maestrokit/steps/mk-plan/references/ui-design.md, a byte copy, recorded', async (_label, agents) => {
    const s = await project();
    await initAgents(s.projectDir, agents);
    await expectInstalled(s.projectDir);
  });
});

describe('update adds references/ui-design.md to an older install (AC10)', () => {
  it.each<[string, readonly Agent[]]>([
    ['Claude Code', ['claude']],
    ['Claude Code + Cursor', ['claude', 'cursor']],
  ])('AC10: %s → the file is added and recorded; a second update is up to date', async (_label, agents) => {
    const s = await project();
    await initAgents(s.projectDir, agents);
    await asInstallWithoutReference(s.projectDir);
    expect(await exists(abs(s.projectDir, INSTALLED_REL))).toBe(false);

    const { result } = await updateIn(s.projectDir);
    await expectInstalled(s.projectDir);
    expect(result.upToDate).toBe(false);
    expect((await readRecord(s.projectDir)).packageVersion).toBe(result.to);
    expect((await updateIn(s.projectDir)).result.upToDate).toBe(true);
  });
});
