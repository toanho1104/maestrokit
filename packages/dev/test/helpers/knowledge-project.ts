import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { makeTempDir, writeText } from './temp.js';

/** Git blob sha of bytes, computed here independently of src/ (sha1 of "blob <len>\0" + bytes). */
export function blobSha(bytes: Buffer | string): string {
  const b = Buffer.from(bytes);
  return createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`), b])).digest('hex');
}

export async function blobShaOf(file: string): Promise<string> {
  return blobSha(await readFile(file));
}

/** A module note with a ## Sources table (format of docs/dev/knowledge/modules/*.md). */
export function noteText(module: string, sources: readonly (readonly [file: string, sha: string])[]): string {
  return [
    `# ${module}`,
    '',
    '## Flows',
    'none',
    '',
    '## Sources',
    'written_at_commit: 0000000',
    '| File | sha |',
    '|---|---|',
    ...sources.map(([file, sha]) => `| \`${file}\` | ${sha} |`),
    '',
  ].join('\n');
}

export interface KnowledgeProject {
  readonly root: string;
  /** project folder (cwd) */
  readonly dir: string;
  /** writes <dir>/<rel> */
  write(rel: string, text: string): Promise<void>;
  /** writes <knowledgeDir>/modules/<module>.md listing `files` with their current sha, cut to `shaLength` */
  note(module: string, files: readonly string[], o?: { knowledgeDir?: string; shaLength?: number }): Promise<void>;
}

export const DEFAULT_KNOWLEDGE = '.maestrokit/knowledge';

/** Temp project (no git) with source files; notes are added with `note()`. */
export async function setupKnowledgeProject(files: Record<string, string>): Promise<KnowledgeProject> {
  const root = await makeTempDir('mk-stale-');
  const dir = path.join(root, 'project');
  const abs = (rel: string): string => path.join(dir, ...rel.split('/'));
  for (const [rel, text] of Object.entries(files)) await writeText(abs(rel), text);
  return {
    root,
    dir,
    write: (rel, text) => writeText(abs(rel), text),
    note: async (module, list, o = {}) => {
      const rows: [string, string][] = [];
      for (const f of list) rows.push([f, (await blobShaOf(abs(f))).slice(0, o.shaLength ?? 12)]);
      await writeText(path.join(dir, ...(o.knowledgeDir ?? DEFAULT_KNOWLEDGE).split('/'), 'modules', `${module}.md`), noteText(module, rows));
    },
  };
}

/** A module entry by note name (`core` or `core.md` — the spec does not pin the suffix). */
export function byModule<T extends { module: string }>(modules: readonly T[], name: string): T | undefined {
  return modules.find((m) => m.module === name || m.module === `${name}.md` || m.module.endsWith(`/${name}.md`));
}
