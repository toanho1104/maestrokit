import { rm, utimes } from 'node:fs/promises';
import path from 'node:path';
import { blobShaOf, noteText } from '../helpers/knowledge-project.js';
import { git, gitCommitAll } from '../helpers/git.js';
import { setupProject } from '../helpers/setup.js';
import { makeTempDir, writeText } from '../helpers/temp.js';
import { runVibe, type Run } from './helpers.js';

export const PART = '2026-12-09-demo';

export interface FlowProject {
  readonly root: string;
  readonly dir: string;
  readonly env: Record<string, string>;
  /** HEAD sha right after init (the part's `Base:`) */
  readonly base: string;
  /** writes <dir>/<rel> */
  write(rel: string, text: string): Promise<void>;
  /** removes <dir>/<rel> */
  remove(rel: string): Promise<void>;
  run(args: readonly string[]): Promise<Run>;
  /** a status.md for a part; defaults: open C5, Base = base */
  status(part: string, o?: { base?: string; c5?: 'todo' | 'done'; decisions?: readonly string[]; notesNone?: string; started?: string }): Promise<void>;
  /** the module note `core` over `files` with their current sha */
  knowledge(files: readonly string[]): Promise<void>;
  /** sets the mtime of <dir>/<rel> to `secondsFromNow` (negative = past) */
  touch(rel: string, secondsFromNow: number): Promise<void>;
}

export const PLAN = '# Plan\n\n| ID | Item |\n|---|---|\n| X1 | first |\n';
export const DECISIONS = '# Decisions\n\n| ID | Text |\n|---|---|\n| D1 | one |\n| D2 | two |\n';

/**
 * A git repo with src/a.ts and src/b.ts, installed with `maestrokit-vibe init` and committed,
 * plus a `.maestrokit/` with notes, plan, decisions, a knowledge note and one open part.
 */
export async function flowProject(o: { install?: boolean; git?: boolean } = {}): Promise<FlowProject> {
  const s = await setupProject('bare', { files: { 'src/a.ts': 'export const a = 1;\n', 'src/b.ts': 'export const b = 1;\n' } });
  const home = await makeTempDir('mk-home-');
  const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
  const dir = s.projectDir;
  const abs = (rel: string): string => path.join(dir, ...rel.split('/'));
  if (o.install !== false) {
    const r = await runVibe(['init', '--learn', 'skip'], dir, env);
    if (r.exitCode !== 0) throw new Error(`init failed: ${r.stderr}`);
    await gitCommitAll(dir, 'init');
  }
  const base = (await git(dir, ['rev-parse', 'HEAD'])).trim();
  const p: FlowProject = {
    root: s.root,
    dir,
    env,
    base,
    write: (rel, text) => writeText(abs(rel), text),
    remove: (rel) => rm(abs(rel), { force: true }),
    run: (args) => runVibe(args, dir, env),
    status: (part, st = {}) =>
      writeText(
        abs(`.maestrokit/specs/${part}/status.md`),
        [
          `# ${part}`,
          `Base: ${st.base ?? base}`,
          ...(st.started === undefined ? [] : [`Started: ${st.started}`]),
          ...(st.decisions === undefined ? [] : [`Decisions at start: ${st.decisions.join(', ')}`]),
          ...(st.notesNone === undefined ? [] : [`Notes: none — ${st.notesNone}`]),
          '',
          '| Step | Who | State |',
          '|---|---|---|',
          '| C1 tests | tester | done |',
          `| C5 close | main | ${st.c5 ?? 'todo'} |`,
          '',
        ].join('\n'),
      ),
    knowledge: async (files) => {
      const rows: [string, string][] = [];
      for (const f of files) rows.push([f, (await blobShaOf(abs(f))).slice(0, 12)]);
      await writeText(abs('.maestrokit/knowledge/modules/core.md'), noteText('core', rows));
    },
    touch: async (rel, sec) => {
      const t = new Date(Date.now() + sec * 1000);
      await utimes(abs(rel), t, t);
    },
  };
  await p.write('.maestrokit/notes/index.md', '# Notes\n\n## Where we are\nPhase one: cooking pasta.\n\n## Next\nlater\n');
  await p.write('.maestrokit/notes/topics/pasta.md', 'Pasta is boiled.\nSauce is simmered with garlic.\n');
  await p.write('.maestrokit/plan.md', PLAN);
  await p.write('.maestrokit/decisions.md', DECISIONS);
  await p.knowledge(['src/a.ts', 'src/b.ts']);
  await p.write('.maestrokit/knowledge/index.md', '# Knowledge\n\ncore module holds a and b\n');
  return p;
}
