import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { recordAgents } from '../core/agents.js';
import { AGENTS_MD, upsertAgentsBlock } from '../core/agents-md.js';
import { planSettings, type SettingsPlan } from '../core/claude-settings.js';
import { MaestroError } from '../core/errors.js';
import { FileChanges } from '../core/file-changes.js';
import { upsertExcludeBlock } from '../core/git-exclude.js';
import { sha256File } from '../core/hash.js';
import {
  abs,
  computeInstallSet,
  CONFIG_PATH,
  excludeEntries as excludeEntriesFor,
  plural,
  RECORD_PATH,
  type SetFile,
} from '../core/install-set.js';
import { readInstallRecord } from '../core/install-record.js';
import type { PackageInfo } from '../core/package.js';
import type { InstallRecord } from '../core/schemas/record.js';
import { symbols, type Io } from '../lib/output.js';

export interface UpdateOptions {
  readonly cwd: string;
  readonly io: Io;
  readonly signal: AbortSignal;
  readonly pkg: PackageInfo;
  /** replace files the user changed, overwrite conflicts, remove changed files the new version no longer ships */
  readonly force: boolean;
  /** Content tree to install from; default = the package root. */
  readonly contentRoot?: string;
  readonly now?: () => Date;
  /** Stack skills to add (`skills add`); they join the record's `skills`. */
  readonly addSkills?: readonly string[];
  /** No summary lines on stdout (the caller prints its own). */
  readonly silent?: boolean;
}

export interface UpdateSummary {
  readonly from: string;
  readonly to: string;
  readonly stack: { readonly id: string; readonly variant: string } | null;
  readonly updated: string[];
  readonly added: string[];
  readonly removed: string[];
  /** files the user changed that were left as they are */
  readonly kept: string[];
  /** new files whose target already existed and was not installed by maestrokit */
  readonly conflicts: string[];
  readonly upToDate: boolean;
}

const byPath = (a: { path: string }, b: { path: string }): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** sha256 of a project file, or null when it does not exist. */
async function diskSha(dir: string, rel: string): Promise<string | null> {
  try {
    return await sha256File(abs(dir, rel));
  } catch {
    return null;
  }
}

/** Folders init creates and update may remove when they are left empty. */
export const MANAGED_DIRS = ['.claude', '.maestrokit', '.agents', '.codex', '.cursor'] as const;
const managed = (folder: string): boolean => MANAGED_DIRS.some((d) => folder.startsWith(`${d}/`));

/** Parent folders of `rel`, deepest first. */
function folders(rel: string): string[] {
  const out: string[] = [];
  for (let dir = path.posix.dirname(rel); dir !== '.' && dir !== ''; dir = path.posix.dirname(dir)) out.push(dir);
  return out;
}

/** Skill folder of a recorded file (`.claude/skills/<name>/…`, `.agents/skills/<name>/…`, `.cursor/skills/<name>/…`). */
const SKILL_DIR = /^\.(?:claude|agents|cursor)\/skills\/([^/]+)\//;

/** `maestrokit update [--force]`: moves an installed project to this package's files. */
export async function runUpdate(o: UpdateOptions): Promise<UpdateSummary> {
  const dir = o.cwd;
  const now = o.now ?? (() => new Date());
  const record = await readInstallRecord(dir);
  if (o.signal.aborted) throw new MaestroError('INTERRUPTED', 'Interrupted — nothing was changed');

  const agents = recordAgents(record.agents);
  // stack skills: the record's, the skill folders an older install placed from its stack profile, and the added ones
  // (`mk-` folders are flows or old step skills, never stack skills)
  const placed = record.files.map((f) => SKILL_DIR.exec(f.path)?.[1]).filter((n): n is string => n !== undefined && !n.startsWith('mk-'));
  const skills = [...new Set([...(record.skills ?? []), ...placed, ...(o.addSkills ?? [])])].sort();
  const set = await computeInstallSet(dir, o.contentRoot ?? o.pkg.root, agents, skills);
  const shipped = new Set(set.items.map((i) => path.posix.basename(i.target)));
  const keptSkills = skills.filter((name) => shipped.has(name));
  const recorded = new Map(record.files.map((f) => [f.path, f]));
  const target = new Map(set.files.map((f) => [f.path, f]));

  const updated: SetFile[] = [];
  const added: SetFile[] = [];
  const removed: string[] = [];
  const kept: string[] = [];
  const keptUnused: string[] = []; // changed by the user but no longer shipped: nothing reads them any more
  const conflicts: string[] = [];
  const nextFiles: { path: string; sha256: string }[] = [];

  for (const file of set.files) {
    const old = recorded.get(file.path);
    const onDisk = await diskSha(dir, file.path);
    if (old !== undefined) {
      const userChanged = onDisk !== null && onDisk !== old.sha256;
      if (userChanged && !o.force) {
        kept.push(file.path);
        nextFiles.push(old);
        continue;
      }
      if (onDisk !== file.sha256) (onDisk === null ? added : updated).push(file);
      nextFiles.push({ path: file.path, sha256: file.sha256 });
      continue;
    }
    if (onDisk !== null && onDisk !== file.sha256 && !o.force) {
      conflicts.push(file.path); // not installed by maestrokit: never overwritten without --force
      continue;
    }
    if (onDisk !== file.sha256) added.push(file);
    nextFiles.push({ path: file.path, sha256: file.sha256 });
  }
  for (const old of record.files) {
    if (target.has(old.path) || old.path === CONFIG_PATH) continue;
    const onDisk = await diskSha(dir, old.path);
    if (onDisk === null) continue; // already gone
    if (onDisk !== old.sha256 && !o.force) {
      kept.push(old.path);
      keptUnused.push(old.path);
      nextFiles.push(old);
      continue;
    }
    removed.push(old.path);
  }
  // config.yml is the developer's: never rewritten by update
  const config = recorded.get(CONFIG_PATH);
  if (config !== undefined) nextFiles.push(config);
  nextFiles.sort(byPath);
  kept.sort();

  const settingsPlan: SettingsPlan | null = agents.includes('claude') ? await planSettings(dir, set.allow) : null;

  // Codex: rewrite the AGENTS.md block, keep the user's text around it
  let agentsMdText: string | null = null; // new text to write, or null when unchanged
  let agentsMd: InstallRecord['agentsMd'] = record.agentsMd;
  if (set.agentsMdBody !== null) {
    const current = await readFile(abs(dir, AGENTS_MD), 'utf8').catch(() => null);
    const next = upsertAgentsBlock(current ?? '', set.agentsMdBody);
    if (next !== current) agentsMdText = next;
    agentsMd = { path: AGENTS_MD, created: record.agentsMd?.created ?? current === null };
  }
  const excludeEntries = excludeEntriesFor(set.project, set.items, settingsPlan?.path ?? null, agentsMd?.created === true ? [AGENTS_MD] : []);
  const sameStack = record.stack === null; // a stack-profile install is rewritten once with `stack: null`
  const sameExclude = JSON.stringify(record.excludeEntries) === JSON.stringify(excludeEntries);
  const nothingToDo =
    record.packageVersion === o.pkg.version &&
    sameStack &&
    sameExclude &&
    updated.length === 0 &&
    added.length === 0 &&
    removed.length === 0 &&
    agentsMdText === null &&
    settingsPlan?.kind !== 'write' &&
    JSON.stringify(record.skills ?? []) === JSON.stringify(keptSkills);
  const summary = {
    from: record.packageVersion,
    to: o.pkg.version,
    stack: null,
    updated: updated.map((f) => f.path),
    added: added.map((f) => f.path),
    removed,
    kept,
    conflicts,
  };
  if (nothingToDo) {
    if (o.silent !== true) o.io.stdout.write(`Already up to date (maestrokit ${o.pkg.version}).\n`);
    return { ...summary, upToDate: true };
  }

  const previous = record.settings ?? null;
  const settings: InstallRecord['settings'] =
    settingsPlan === null
      ? record.settings
      : settingsPlan.kind === 'skip'
        ? (previous ?? null)
        : {
            path: settingsPlan.path,
            created: previous?.created ?? (settingsPlan.kind === 'write' && settingsPlan.before === null),
            added: [...new Set([...(previous?.added ?? []), ...(settingsPlan.kind === 'write' ? settingsPlan.added : [])])],
          };
  const nextRecord: InstallRecord = {
    recordVersion: 1,
    packageVersion: o.pkg.version,
    installedAt: now().toISOString(),
    stack: summary.stack,
    files: nextFiles,
    excludeEntries,
    ...(settings === undefined ? {} : { settings }),
    agents,
    ...(agentsMd === undefined ? {} : { agentsMd }),
    ...(keptSkills.length === 0 ? {} : { skills: keptSkills }),
  };

  const changes = new FileChanges(dir);
  const git = set.project.git;
  let excludeBefore: string | null | undefined; // undefined = not touched
  const check = (): void => {
    if (o.signal.aborted) throw new MaestroError('INTERRUPTED', 'Interrupted — nothing was changed');
  };
  try {
    for (const file of [...updated, ...added]) {
      check();
      if (file.text !== undefined) await changes.writeText(file.path, file.text);
      else if (file.source !== undefined) await changes.write(file.path, file.source);
    }
    for (const rel of removed) {
      check();
      await changes.remove(rel);
    }
    const emptied = [...new Set(removed.flatMap(folders))].sort((a, b) => b.length - a.length);
    for (const folder of emptied) {
      if (managed(folder)) await changes.removeDirIfEmpty(folder);
    }
    if (settingsPlan?.kind === 'write') await changes.writeText(settingsPlan.path, settingsPlan.text);
    if (agentsMdText !== null) await changes.writeText(AGENTS_MD, agentsMdText);
    check();
    if (git !== null && excludeEntries !== null) {
      excludeBefore = await readFile(git.excludePath, 'utf8').catch(() => null);
      await mkdir(path.dirname(git.excludePath), { recursive: true });
      await writeFile(git.excludePath, upsertExcludeBlock(excludeBefore ?? '', excludeEntries));
    }
    await changes.writeText(RECORD_PATH, `${JSON.stringify(nextRecord, null, 2)}\n`);
    check();
    await changes.commit();
  } catch (error) {
    const failed = await changes.rollback();
    if (git !== null && excludeBefore !== undefined) {
      // restore the old text, or remove the file this run created (step 5 F2)
      const undo = excludeBefore === null ? rm(git.excludePath, { force: true }) : writeFile(git.excludePath, excludeBefore);
      await undo.catch(() => failed.push(git.excludePath));
    }
    if (error instanceof MaestroError && error.code === 'INTERRUPTED' && failed.length === 0) throw error;
    throw new MaestroError('WRITE_FAILED', 'Update failed — the previous files were restored', {
      paths: failed,
      ...(failed.length > 0 ? { hint: 'These could not be restored; fix them by hand.' } : {}),
      cause: error,
    });
  }

  const lines = [
    `${symbols.success} maestrokit ${summary.from} → ${summary.to} updated`,
    `  ${String(updated.length)} updated · ${String(added.length)} added · ${String(removed.length)} removed`,
    ...kept.map((p) => `  kept (you changed it): ${p}`),
    ...conflicts.map((p) => `  kept (not installed by maestrokit): ${p}`),
  ];
  if (kept.length > 0 || conflicts.length > 0) lines.push('Run maestrokit update --force to replace them.');
  if (keptUnused.length > 0) lines.push(`${plural(keptUnused.length, 'kept file')} no longer shipped: the flows no longer read them; --force removes them.`);
  if (settingsPlan?.kind === 'skip') o.io.stderr.write(`${symbols.warning} ${settingsPlan.warning}\n`);
  if (o.silent !== true) o.io.stdout.write(`${lines.join('\n')}\n`);
  return { ...summary, upToDate: false };
}
