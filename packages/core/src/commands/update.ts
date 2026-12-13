import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import { agentAllowLines, recordAgents, type AgentId } from '../agents.js';
import { AGENTS_MD, removeAgentsBlock, upsertAgentsBlock } from '../agents-md.js';
import { CODEX_HOOKS_PATH, planCodexHooks, planCodexHooksRemoval, type CodexHooksPlan, type CodexHooksRemoval } from '../codex-hooks.js';
import { planSettings, planSettingsRemoval, type SettingsPlan, type SettingsRemoval } from '../claude-settings.js';
import { MaestroError } from '../errors.js';
import { FileChanges } from '../file-changes.js';
import { upsertExcludeBlock } from '../git-exclude.js';
import { sha256File } from '../hash.js';
import {
  abs,
  computeInstallSet,
  CONFIG_PATH,
  excludeEntries as excludeEntriesFor,
  plural,
  RECORD_PATH,
  type SetFile,
} from '../install-set.js';
import { readInstallRecord } from '../install-record.js';
import type { PackageInfo } from '../package.js';
import type { InstallRecord } from '../schemas/record.js';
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
  /** The new agent set (checked by the caller); default = the recorded agents. */
  readonly agents?: readonly AgentId[];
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
  /** the recorded agents and the agents after this update (equal unless `agents` changed them) */
  readonly agents: { readonly from: AgentId[]; readonly to: AgentId[] };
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
/** Agent top folders are removed too when left empty; `.maestrokit/` itself never. */
const managed = (folder: string): boolean => MANAGED_DIRS.some((d) => folder.startsWith(`${d}/`) || (d !== '.maestrokit' && folder === d));

/** Parent folders of `rel`, deepest first. */
function folders(rel: string): string[] {
  const out: string[] = [];
  for (let dir = path.posix.dirname(rel); dir !== '.' && dir !== ''; dir = path.posix.dirname(dir)) out.push(dir);
  return out;
}

/** Skill folder of a recorded file (`.claude/skills/<name>/…`, `.agents/skills/<name>/…`, `.cursor/skills/<name>/…`). */
const SKILL_DIR = /^\.(?:claude|agents|cursor)\/skills\/([^/]+)\//;

/** `<name> update [--force]`: moves an installed project to this package's files. */
export async function runUpdate(o: UpdateOptions): Promise<UpdateSummary> {
  const dir = o.cwd;
  const name = o.pkg.edition.name;
  const now = o.now ?? (() => new Date());
  const record = await readInstallRecord(dir, name);
  if (o.signal.aborted) throw new MaestroError('INTERRUPTED', 'Interrupted — nothing was changed');
  // an older CLI (global copy, npx cache) must not move the project back by accident; a recorded version that is not semver never blocks
  const older =
    semver.valid(record.packageVersion) !== null && semver.valid(o.pkg.version) !== null && semver.lt(o.pkg.version, record.packageVersion);
  if (older && !o.force) {
    throw new MaestroError(
      'OLDER_CLI',
      `This project was set up with ${name} ${record.packageVersion}, but this is ${o.pkg.version} (older) — nothing was changed`,
      { hint: `Run npx ${name}@${record.packageVersion} update or npx ${name}@latest update; or add --force to go back to ${o.pkg.version} on purpose.` },
    );
  }

  const fromAgents = recordAgents(record.agents);
  const agents = o.agents === undefined ? fromAgents : [...o.agents];
  const sameAgents = JSON.stringify(agents) === JSON.stringify(fromAgents);
  // stack skills: the record's, the skill folders an older install placed from its stack profile, and the added ones
  // (`mk-` folders are flows or old step skills, never stack skills)
  const placed = record.files.map((f) => SKILL_DIR.exec(f.path)?.[1]).filter((n): n is string => n !== undefined && !n.startsWith('mk-'));
  const skills = [...new Set([...(record.skills ?? []), ...placed, ...(o.addSkills ?? [])])].sort();
  const set = await computeInstallSet(dir, o.contentRoot ?? o.pkg.root, name, agents, skills, undefined, o.pkg.edition.flowTools, o.pkg.edition.flows);
  const shipped = new Set(set.items.map((i) => path.posix.basename(i.target)));
  const keptSkills = skills.filter((skill) => shipped.has(skill));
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
      if (onDisk === file.sha256) {
        // already the shipped content (also when the user edited it to exactly that): up to date, nothing to write
        nextFiles.push({ path: file.path, sha256: file.sha256 });
        continue;
      }
      const userChanged = onDisk !== null && onDisk !== old.sha256;
      if (userChanged && !o.force) {
        // nothing new shipped for it: keep the edit without listing it or hinting --force
        if (file.sha256 !== old.sha256) kept.push(file.path);
        nextFiles.push(old);
        continue;
      }
      (onDisk === null ? added : updated).push(file);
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

  const settingsPlan: SettingsPlan | null = agents.includes('claude') ? await planSettings(dir, set.allow, set.hooks) : null;
  // Claude Code dropped: take back the rules init added, as uninstall does
  const settingsRemoval: SettingsRemoval = agents.includes('claude') ? { kind: 'none' } : await planSettingsRemoval(dir, record.settings);

  // Codex hooks: merge ours into `.codex/hooks.json`; Codex dropped → take ours back, as uninstall does
  const codexHooksPlan: CodexHooksPlan | null = set.codexHooks.length > 0 ? await planCodexHooks(dir, set.codexHooks) : null;
  const codexHooksRemoval: CodexHooksRemoval = set.codexHooks.length > 0 ? { kind: 'none' } : await planCodexHooksRemoval(dir, record.codexHooks);
  const previousHooks = record.codexHooks ?? null;
  const codexHooks: InstallRecord['codexHooks'] =
    codexHooksPlan === null || codexHooksPlan.kind === 'skip'
      ? codexHooksPlan === null
        ? undefined
        : previousHooks
      : { path: CODEX_HOOKS_PATH, created: previousHooks?.created ?? (codexHooksPlan.kind === 'write' && codexHooksPlan.before === null) };

  // Codex: rewrite the AGENTS.md block, keep the user's text around it
  let agentsMdText: string | null = null; // new text to write, or null when unchanged
  let agentsMd: InstallRecord['agentsMd'] = record.agentsMd;
  if (set.agentsMdBody !== null) {
    const current = await readFile(abs(dir, AGENTS_MD), 'utf8').catch(() => null);
    const next = upsertAgentsBlock(current ?? '', set.agentsMdBody);
    if (next !== current) agentsMdText = next;
    agentsMd = { path: AGENTS_MD, created: record.agentsMd?.created ?? current === null };
  }
  // no agent of the new set reads AGENTS.md: take the block out, delete a file maestrokit created and left blank
  let agentsMdDelete = false;
  if (set.agentsMdBody === null && record.agentsMd != null) {
    const current = await readFile(abs(dir, record.agentsMd.path), 'utf8').catch(() => null);
    if (current !== null) {
      const next = removeAgentsBlock(current);
      if (record.agentsMd.created && next.trim() === '') agentsMdDelete = true;
      else if (next !== current) agentsMdText = next;
    }
    agentsMd = undefined;
  }
  const excludeEntries = excludeEntriesFor(set.project, set.items, settingsPlan?.path ?? null, [...(agentsMd?.created === true ? [AGENTS_MD] : []), ...(codexHooks?.created === true ? [CODEX_HOOKS_PATH] : [])]);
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
    !agentsMdDelete &&
    sameAgents &&
    settingsRemoval.kind === 'none' &&
    settingsPlan?.kind !== 'write' &&
    codexHooksRemoval.kind === 'none' &&
    codexHooksPlan?.kind !== 'write' &&
    JSON.stringify(record.codexHooks ?? null) === JSON.stringify(codexHooks ?? null) &&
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
    agents: { from: fromAgents, to: [...agents] },
  };
  if (nothingToDo) {
    if (o.silent !== true) o.io.stdout.write(`Already up to date (${name} ${o.pkg.version}).\n`);
    return { ...summary, upToDate: true };
  }

  const previous = record.settings ?? null;
  const settings: InstallRecord['settings'] =
    settingsPlan === null
      ? undefined // no Claude Code in the new set (dropped rules: settingsRemoval)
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
    ...(codexHooks == null ? {} : { codexHooks }),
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
    if (settingsRemoval.kind === 'write' && record.settings) await changes.writeText(record.settings.path, settingsRemoval.text);
    if (settingsRemoval.kind === 'delete' && record.settings) await changes.remove(record.settings.path);
    if (codexHooksRemoval.kind === 'write' && record.codexHooks) await changes.writeText(record.codexHooks.path, codexHooksRemoval.text);
    if (codexHooksRemoval.kind === 'delete' && record.codexHooks) await changes.remove(record.codexHooks.path);
    const gone = [
      ...removed,
      ...(settingsRemoval.kind === 'delete' && record.settings ? [record.settings.path] : []),
      ...(codexHooksRemoval.kind === 'delete' && record.codexHooks ? [record.codexHooks.path] : []),
    ];
    const emptied = [...new Set(gone.flatMap(folders))].sort((a, b) => b.length - a.length);
    for (const folder of emptied) {
      if (managed(folder)) await changes.removeDirIfEmpty(folder);
    }
    if (settingsPlan?.kind === 'write') await changes.writeText(settingsPlan.path, settingsPlan.text);
    if (codexHooksPlan?.kind === 'write') await changes.writeText(codexHooksPlan.path, codexHooksPlan.text);
    if (agentsMdText !== null) await changes.writeText(record.agentsMd?.path ?? AGENTS_MD, agentsMdText);
    if (agentsMdDelete && record.agentsMd) await changes.remove(record.agentsMd.path);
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
    `${symbols.success} ${name} ${summary.from} → ${summary.to}${older ? ' (older)' : ''} updated`,
    `  ${String(updated.length)} updated · ${String(added.length)} added · ${String(removed.length)} removed`,
    ...(sameAgents ? [] : [`  agents: ${fromAgents.join(',')} → ${agents.join(',')}`, ...agentAllowLines(agents.filter((a) => !fromAgents.includes(a)), set.prefixes)]),
    ...kept.map((p) => `  kept (you changed it): ${p}`),
    ...conflicts.map((p) => `  kept (not installed by ${name}): ${p}`),
  ];
  if (kept.length > 0 || conflicts.length > 0) lines.push(`Run ${name} update --force to replace them.`);
  if (keptUnused.length > 0) lines.push(`${plural(keptUnused.length, 'kept file')} no longer shipped: the flows no longer read them; --force removes them.`);
  if (settingsPlan?.kind === 'skip') o.io.stderr.write(`${symbols.warning} ${settingsPlan.warning}\n`);
  if (codexHooksPlan?.kind === 'skip') o.io.stderr.write(`${symbols.warning} ${codexHooksPlan.warning}\n`);
  if (o.silent !== true) o.io.stdout.write(`${lines.join('\n')}\n`);
  return { ...summary, upToDate: false };
}
