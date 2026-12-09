import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { FLUTTER_APP_PUBSPEC, MAIN_DART } from '../helpers/pubspec.js';
import { setupProject, type ProjectSetup, type SetupOptions } from '../helpers/project.js';
import { removeDir, type FixtureName } from '../helpers/temp.js';
import { initWith, updateIn } from '../helpers/update.js';

// stack-free core — init seeded config.yml `commands:` from the detected profile; update added it once to old installs (BR4, AC6).
// Changed for git-required init (BR2, BR5): no stack profile any more — init seeds nothing (init-git-learn.test.ts AC2) and update
// never adds `commands:`; config.yml is left as the user has it.

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(fixture: FixtureName, options: SetupOptions = {}): Promise<ProjectSetup> {
  const s = await setupProject(fixture, options);
  cleanup.push(s.root);
  return s;
}
const flutterApp = (): Promise<ProjectSetup> =>
  project('no-manifest', { files: { 'pubspec.yaml': FLUTTER_APP_PUBSPEC, 'lib/main.dart': MAIN_DART } });

const configFile = (dir: string): string => path.join(dir, '.maestrokit', 'config.yml');
const readConfigText = (dir: string): Promise<string> => readFile(configFile(dir), 'utf8');
const commandsOf = async (dir: string): Promise<unknown> => (parse(await readConfigText(dir)) as { commands?: unknown }).commands;

/** An install from before `commands:`: the user's own config.yml, with a comment and keepSpecs changed. */
const OLD_USER_CONFIG = '# my settings\nkeepSpecs: 5\nlanguage: auto\ntesterModel: inherit\n';

describe('update leaves config.yml commands: alone (AC6; git-required init BR5)', () => {
  async function oldFlutterInstall(): Promise<ProjectSetup> {
    const s = await flutterApp();
    await initWith(s.projectDir, { version: '0.0.1' });
    await writeFile(configFile(s.projectDir), OLD_USER_CONFIG);
    return s;
  }

  it('AC6: old Flutter install without commands: → update adds none; config.yml byte for byte', async () => {
    const s = await oldFlutterInstall();
    await updateIn(s.projectDir);
    const text = await readConfigText(s.projectDir);
    expect(text).toBe(OLD_USER_CONFIG);
    expect(await commandsOf(s.projectDir)).toBeUndefined();
  });

  it('AC6: a second update leaves config.yml byte for byte', async () => {
    const s = await oldFlutterInstall();
    await updateIn(s.projectDir);
    const first = await readConfigText(s.projectDir);
    await updateIn(s.projectDir);
    expect(await readConfigText(s.projectDir)).toBe(first);
  });

  it('AC6: update never overwrites a commands: the user already has', async () => {
    const s = await flutterApp();
    await initWith(s.projectDir, { version: '0.0.1' });
    const mine = `${OLD_USER_CONFIG}commands:\n  test: "make test"\n`;
    await writeFile(configFile(s.projectDir), mine);
    await updateIn(s.projectDir);
    expect(await readConfigText(s.projectDir)).toBe(mine);
  });
});
