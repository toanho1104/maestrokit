import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { processSkillNames, sourceSkill } from './content.js';
import { gitExcludePath } from './git.js';
import { exists, listTree, REPO_ROOT, sha256Hex, writeText } from './temp.js';

/** Step skills out of the skill menus: helpers shared by the step-file tests and the tests they moved. */

export const STEPS_REL = '.maestrokit/steps';
/** The step skills the flows read by path (BR1). */
export const STEP_SKILLS = ['mk-clarify', 'mk-debug', 'mk-design-system', 'mk-doc', 'mk-implement', 'mk-knowledge', 'mk-plan', 'mk-stack-skill', 'mk-test'] as const;

const abs = (dir: string, rel: string): string => path.join(dir, ...rel.split('/'));

/** Content-root folder of the fake stack: its skills are stack skills (`tech/frameworks/fake/<name>/`). */
export const FAKE_STACK_DIR = 'tech/frameworks/fake';

/**
 * Content files for fake stack skills (`tech/frameworks/fake/<name>/`), installed to `.claude/skills/<name>/` when added
 * (`addSkills` / `skills add`), never as a step.
 * Changed for git-required init (BR2): no stack.yaml — init installs no stack skill; add them after init.
 * `files`: skill-relative POSIX path (`alpha/SKILL.md`, `alpha/references/r.md`) → text.
 */
export function fakeStack(files: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rel, text] of Object.entries(files)) out[`${FAKE_STACK_DIR}/${rel}`] = text;
  return out;
}

interface RawRecord {
  packageVersion: string;
  files: { path: string; sha256: string }[];
  excludeEntries: string[] | null;
  [key: string]: unknown;
}

/** Files of a source step skill (folder-relative POSIX), read from the repo. */
async function sourceStepFiles(name: string): Promise<{ rel: string; text: string }[]> {
  const sk = await sourceSkill(name);
  return Promise.all(sk.files.map(async (rel) => ({ rel, text: await readFile(abs(REPO_ROOT, `${sk.dir}/${rel}`), 'utf8') })));
}

/**
 * Turns a fresh install into the layout the previous version wrote (BR5): step skills as skill folders —
 * `.claude/skills/<step>/` (Claude) and `.agents/skills/<step>/`, `.agents/skills/mk-rules/`, `.agents/skills/mk-tester/` (Codex) —
 * recorded with their sha256 and listed in the record and the exclude block; `.maestrokit/steps/` removed from disk and record;
 * packageVersion set to `version`. Returns the old file paths it added.
 */
export async function asPreviousInstall(
  projectDir: string,
  agents: { claude?: boolean; codex?: boolean },
  version = '0.0.0-old',
): Promise<string[]> {
  const recordPath = abs(projectDir, '.maestrokit/install.json');
  const record = JSON.parse(await readFile(recordPath, 'utf8')) as RawRecord;
  const oldFiles: { path: string; text: string }[] = [];
  const oldDirs: string[] = [];
  for (const name of await processSkillNames()) {
    const files = await sourceStepFiles(name);
    if (agents.claude === true) {
      oldDirs.push(`.claude/skills/${name}`);
      for (const f of files) oldFiles.push({ path: `.claude/skills/${name}/${f.rel}`, text: f.text });
    }
    if (agents.codex === true) {
      oldDirs.push(`.agents/skills/${name}`);
      for (const f of files) oldFiles.push({ path: `.agents/skills/${name}/${f.rel}`, text: f.text });
      oldFiles.push({ path: `.agents/skills/${name}/agents/openai.yaml`, text: 'policy:\n  allow_implicit_invocation: false\n' });
    }
  }
  if (agents.codex === true) {
    for (const name of ['mk-rules', 'mk-tester']) {
      oldDirs.push(`.agents/skills/${name}`);
      oldFiles.push({ path: `.agents/skills/${name}/SKILL.md`, text: `---\nname: ${name}\ndescription: old ${name}\n---\n# old ${name}\n` });
      oldFiles.push({ path: `.agents/skills/${name}/agents/openai.yaml`, text: 'policy:\n  allow_implicit_invocation: false\n' });
    }
  }
  for (const f of oldFiles) await writeText(abs(projectDir, f.path), f.text);

  const stepsDir = abs(projectDir, STEPS_REL);
  if (await exists(stepsDir)) await rm(stepsDir, { recursive: true, force: true });
  record.files = [
    ...record.files.filter((f) => !f.path.startsWith(`${STEPS_REL}/`)),
    ...oldFiles.map((f) => ({ path: f.path, sha256: sha256Hex(f.text) })),
  ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  record.packageVersion = version;

  if (record.excludeEntries !== null) {
    const extra = oldDirs.map((d) => `/${d}/`);
    record.excludeEntries = [...record.excludeEntries, ...extra];
    const excludePath = await gitExcludePath(projectDir);
    const lines = (await readFile(excludePath, 'utf8')).replace(/\r\n/g, '\n').split('\n');
    const end = lines.findIndex((l) => l.startsWith('# <<< maestrokit'));
    if (end < 0) throw new Error('no maestrokit exclude block');
    lines.splice(end, 0, ...extra);
    await writeFile(excludePath, lines.join('\n'));
  }
  await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  return oldFiles.map((f) => f.path).sort();
}

/** Files under `.maestrokit/steps/` (steps-relative POSIX, sorted); [] when the folder is missing. */
export async function stepTree(projectDir: string): Promise<string[]> {
  const dir = abs(projectDir, STEPS_REL);
  if (!(await exists(dir))) return [];
  return (await listTree(dir)).filter((r) => !r.endsWith('/'));
}
