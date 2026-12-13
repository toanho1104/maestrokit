import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildMap, importsOfFiles, indexedAppFiles } from './code-map.js';
import { gitBlobSha } from './hash.js';
import { DEFAULT_KNOWLEDGE_DIR } from './knowledge-dir.js';

export { DEFAULT_KNOWLEDGE_DIR };

export interface SourceRow {
  readonly file: string;
  readonly sha: string;
}

export interface StaleModule {
  readonly module: string;
  readonly changed: string[];
  readonly missing: string[];
  readonly new: string[];
  /** listed files that directly import a CHANGED file */
  readonly depChanged: string[];
}

export interface StaleReport {
  readonly notes: number;
  readonly modules: StaleModule[];
  readonly fresh: boolean;
  /** false = no knowledge folder */
  readonly found: boolean;
  /** asked-for module names with no note, in input order, once each */
  readonly unknown: string[];
  /** every note's module name, sorted */
  readonly known: string[];
  /** every file any note lists, normalised */
  readonly listed: string[];
}

const ROW = /^\|\s*`?([^`|\s]+)`?\s*\|\s*([0-9a-f]{7,40})\s*\|/i;

/** Rows of the `## Sources` table of a module note. */
export function parseSources(markdown: string): SourceRow[] {
  const rows: SourceRow[] = [];
  let inSources = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^#{1,6}\s/.test(line)) {
      inSources = /^##\s+Sources\s*$/.test(line);
      continue;
    }
    if (!inSources) continue;
    const m = ROW.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined) rows.push({ file: m[1], sha: m[2].toLowerCase() });
  }
  return rows;
}

async function shaOrNull(file: string): Promise<string | null> {
  try {
    return await gitBlobSha(file);
  } catch {
    return null;
  }
}

async function filesIn(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name);
  } catch {
    return [];
  }
}

/**
 * Compares every note's Sources table with the files. With `modules`, only those notes are reported (input order,
 * once each); CHANGED is still computed for every note, so DEP-CHANGED sees changes listed elsewhere.
 */
export async function runStale(o: { cwd: string; name: string; knowledgeDir?: string; modules?: readonly string[]; readOnly?: boolean }): Promise<StaleReport> {
  const modulesDir = path.resolve(o.cwd, o.knowledgeDir ?? DEFAULT_KNOWLEDGE_DIR, 'modules');
  let noteFiles: string[];
  try {
    noteFiles = (await readdir(modulesDir)).filter((f) => f.endsWith('.md')).sort();
  } catch {
    return { notes: 0, modules: [], fresh: true, found: false, unknown: [], known: [], listed: [] };
  }

  const names = noteFiles.map((f) => f.slice(0, -3));
  const asked = [...new Set(o.modules ?? [])];
  const unknown = asked.filter((m) => !names.includes(m));
  // named notes first (in the order asked), so a NEW file goes to the first named module that holds its folder
  const order = [...asked.filter((m) => names.includes(m)), ...names.filter((n) => !asked.includes(n))];
  const notes = await Promise.all(
    order.map((n) => `${n}.md`).map(async (f) => ({
      module: f.slice(0, -3),
      rows: parseSources(await readFile(path.join(modulesDir, f), 'utf8')),
    })),
  );
  const listed = new Set(notes.flatMap((n) => n.rows.map((r) => path.posix.normalize(r.file))));

  const results: { module: string; changed: string[]; missing: string[]; new: string[]; rows: string[] }[] = [];
  const reportedNew = new Set<string>();
  // NEW lists only what the code map would index; the globs run once, and only when a folder has an unlisted file
  let indexed: Set<string> | null = null;
  for (const note of notes) {
    const changed: string[] = [];
    const missing: string[] = [];
    const folders = new Set<string>();
    const rows: string[] = [];
    for (const row of note.rows) {
      const rel = path.posix.normalize(row.file);
      rows.push(rel);
      folders.add(path.posix.dirname(rel));
      const sha = await shaOrNull(path.join(o.cwd, ...rel.split('/')));
      if (sha === null) missing.push(rel);
      else if (!sha.startsWith(row.sha)) changed.push(rel);
    }
    const added: string[] = [];
    for (const folder of [...folders].sort()) {
      for (const name of (await filesIn(path.join(o.cwd, ...folder.split('/')))).sort()) {
        const rel = folder === '.' ? name : `${folder}/${name}`;
        // F2: a NEW file is reported once, under the first module by name
        if (!listed.has(rel) && !reportedNew.has(rel)) {
          indexed ??= await indexedAppFiles(o.cwd);
          if (!indexed.has(rel)) continue;
          reportedNew.add(rel);
          added.push(rel);
        }
      }
    }
    // a file a listed file imports and no note lists is NEW too, wherever it sits
    const imported = rows.length === 0 ? new Map<string, string[]>() : await importsOfFiles(o.cwd, o.name, rows);
    for (const rel of rows) {
      for (const dep of imported.get(rel) ?? []) {
        if (listed.has(dep) || reportedNew.has(dep)) continue;
        indexed ??= await indexedAppFiles(o.cwd);
        if (!indexed.has(dep)) continue;
        reportedNew.add(dep);
        added.push(dep);
      }
    }
    results.push({ module: note.module, changed, missing, new: added, rows });
  }

  // DEP-CHANGED = a listed file whose direct import is CHANGED in some note
  const changedAll = new Set(results.flatMap((r) => r.changed));
  // the map is needed only for DEP-CHANGED, which needs a CHANGED file
  const importsOf = new Map<string, string[]>();
  if (changedAll.size > 0) {
    const { map } = await buildMap({ cwd: o.cwd, name: o.name, ...(o.knowledgeDir === undefined ? {} : { knowledgeDir: o.knowledgeDir }), ...(o.readOnly === true ? { readOnly: true } : {}) });
    for (const f of map.files) importsOf.set(f.path, f.imports.flatMap((i) => (i.resolved === null ? [] : [i.resolved])));
  }
  const reported = asked.length > 0 ? results.filter((r) => asked.includes(r.module)) : results;
  const modules: StaleModule[] = reported.map((r) => ({
    module: r.module,
    changed: r.changed,
    missing: r.missing,
    new: r.new,
    depChanged: r.rows.filter((f) => !changedAll.has(f) && (importsOf.get(f) ?? []).some((d) => changedAll.has(d))),
  }));
  const fresh = modules.every((m) => m.changed.length + m.missing.length + m.new.length + m.depChanged.length === 0);
  return { notes: notes.length, modules, fresh, found: true, unknown, known: names, listed: [...listed] };
}
