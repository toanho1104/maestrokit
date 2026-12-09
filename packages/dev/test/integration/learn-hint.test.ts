// /mk-learn (AC6, BR6): `countSourceFiles` and the init hint line for a project that already has code.
// code-map-md spec: the hint names /mk-learn-shallow (AC7, BR8); init installs the two learn commands; update removes the old /mk-learn (AC6).
// Changed for git-required init (BR3, BR6): the init hint line (LEARN_HINT_LINE) is replaced by the learn step (init-git-learn.test.ts,
// learn-step.test.ts); countSourceFiles uses the default globs only (a leftover stack.yaml is ignored).
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { countSourceFiles } from '@maestrokit/core/code-map.js';
import { setupCodeProject } from '../helpers/code-project.js';
import { initIn, setupProject, type ProjectSetup } from '../helpers/project.js';
import { exists, makeTempDir, readJson, removeDir, sha256Hex, type FixtureName } from '../helpers/temp.js';
import { readRecord, updateIn } from '../helpers/update.js';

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

async function project(fixture: FixtureName, files: Record<string, string> = {}): Promise<ProjectSetup> {
  const s = await setupProject(fixture, { files });
  cleanup.push(s.root);
  return s;
}

describe('countSourceFiles (AC6)', () => {
  it('AC6: counts the source files with the default globs and the map ignores (node_modules, ios, android, dist, build)', async () => {
    const p = await setupCodeProject();
    cleanup.push(p.root);
    for (const rel of ['node_modules/pkg/index.js', 'ios/Pods/x.js', 'android/app/y.js', 'dist/out.js', 'build/b.js', 'src/data.json']) {
      await p.write(rel, 'export const x = 1;\n');
    }
    expect(await countSourceFiles(p.dir)).toBe(14); // CODE_FIXTURE_SOURCES
  });

  it('AC7 (git-required init BR6): a leftover `.maestrokit/stack.yaml` source_globs is ignored (default globs); an empty folder → 0', async () => {
    const p = await setupCodeProject();
    cleanup.push(p.root);
    await p.write('.maestrokit/stack.yaml', 'source_globs: ["src/**/*.{ts,tsx,js,jsx}"]\n');
    expect(await countSourceFiles(p.dir)).toBe(14); // app.config.ts and babel.config.js count too
    const empty = await makeTempDir('mk-empty-');
    cleanup.push(empty);
    expect(await countSourceFiles(empty)).toBe(0);
  });
});

// Removed for git-required init (BR3): "learn hint text" and "init hint for /mk-learn-shallow" — init no longer prints LEARN_HINT_LINE;
// the learn step prints the command (init-git-learn.test.ts AC3, AC4) and the 20-file threshold is the prompt default (learn-step.test.ts).

describe('update removes the old /mk-learn (BR8, AC6)', () => {
  it('AC6: init installs mk-learn-shallow.md and mk-learn-deep.md; an old unchanged .claude/commands/mk-learn.md is removed by update and dropped from install.json', async () => {
    const s = await project('bare');
    await initIn(s.projectDir);
    // moved from "init installs /mk-learn": the two new commands are written and recorded, the old one is not
    const installed = await readJson<{ files: Array<{ path: string }> }>(path.join(s.projectDir, '.maestrokit', 'install.json'));
    for (const name of ['mk-learn-shallow.md', 'mk-learn-deep.md']) {
      expect(await exists(path.join(s.projectDir, '.claude', 'commands', name)), name).toBe(true);
      expect(installed.files.map((f) => f.path)).toContain(`.claude/commands/${name}`);
    }
    expect(await exists(path.join(s.projectDir, '.claude', 'commands', 'mk-learn.md'))).toBe(false);
    // simulate the older install: mk-learn.md written and recorded by maestrokit, never edited by the user
    const rel = '.claude/commands/mk-learn.md';
    const file = path.join(s.projectDir, ...rel.split('/'));
    const old = '---\ndescription: Build the knowledge tree up front.\n---\n# old /mk-learn\n';
    await writeFile(file, old);
    const recordPath = path.join(s.projectDir, '.maestrokit', 'install.json');
    const record = JSON.parse(await readFile(recordPath, 'utf8')) as { packageVersion: string; files: { path: string; sha256: string }[] };
    record.packageVersion = '0.0.0-old';
    record.files = [...record.files.filter((f) => f.path !== rel), { path: rel, sha256: sha256Hex(old) }];
    await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);

    await updateIn(s.projectDir);
    expect(await exists(file)).toBe(false);
    expect((await readRecord(s.projectDir)).files.map((f) => f.path)).not.toContain(rel);
    expect(await exists(path.join(s.projectDir, '.claude', 'commands', 'mk-learn-shallow.md'))).toBe(true);
  });
});
