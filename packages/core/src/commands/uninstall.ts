import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { confirm, isCancel } from '@clack/prompts';
import { removeAgentsBlock } from '../agents-md.js';
import { planCodexHooksRemoval } from '../codex-hooks.js';
import { planSettingsRemoval } from '../claude-settings.js';
import { MaestroError } from '../errors.js';
import { FileChanges } from '../file-changes.js';
import { removeExcludeBlock } from '../git-exclude.js';
import { sha256File } from '../hash.js';
import { readInstallRecord } from '../install-record.js';
import { abs, MAESTROKIT_DIR, plural } from '../install-set.js';
import type { PackageInfo } from '../package.js';
import { readProject } from '../project.js';
import { isInteractive, symbols, type Io } from '../lib/output.js';

export interface UninstallOptions {
  readonly cwd: string;
  readonly io: Io;
  readonly signal: AbortSignal;
  readonly pkg: PackageInfo;
  /** skip the confirmation (required without a TTY) */
  readonly yes: boolean;
}

export interface UninstallSummary {
  /** recorded files that were removed */
  readonly files: number;
  /** removed files the user had changed (listed, and removed anyway) */
  readonly modified: string[];
  readonly rulesRemoved: number;
  readonly excludeRemoved: boolean;
}

export const confirmQuestion = (name: string): string => `Remove ${name} and ${MAESTROKIT_DIR}/ (knowledge tree, specs)?`;

/** Top folders init creates for the agents; removed only when left empty. */
const AGENT_DIRS = ['.claude', '.agents', '.codex', '.cursor'];
const inAgentDir = (folder: string): boolean => AGENT_DIRS.some((d) => folder === d || folder.startsWith(`${d}/`));

/** Parent folders of `rel`, deepest first. */
function folders(rel: string): string[] {
  const out: string[] = [];
  for (let dir = path.posix.dirname(rel); dir !== '.' && dir !== ''; dir = path.posix.dirname(dir)) out.push(dir);
  return out;
}

async function confirmed(o: UninstallOptions): Promise<void> {
  if (o.yes) return;
  if (!isInteractive(o.io)) {
    throw new MaestroError('CONFIRMATION_REQUIRED', 'Refusing to remove without confirmation', {
      hint: `Run ${o.pkg.edition.name} uninstall --yes in scripts.`,
    });
  }
  const answer = await confirm({ message: confirmQuestion(o.pkg.edition.name), initialValue: false });
  if (isCancel(answer) || !answer) {
    throw new MaestroError('CONFIRMATION_REQUIRED', 'Nothing was removed.');
  }
}

/** `<name> uninstall [--yes]`: removes everything init installed. */
export async function runUninstall(o: UninstallOptions): Promise<UninstallSummary> {
  const dir = o.cwd;
  const record = await readInstallRecord(dir, o.pkg.edition.name);
  await confirmed(o);
  if (o.signal.aborted) throw new MaestroError('INTERRUPTED', 'Interrupted — nothing was removed');

  const outside = record.files.filter((f) => !f.path.startsWith(`${MAESTROKIT_DIR}/`));
  const modified: string[] = [];
  const present: string[] = [];
  for (const f of outside) {
    let sha: string;
    try {
      sha = await sha256File(abs(dir, f.path));
    } catch {
      continue; // already gone
    }
    present.push(f.path);
    if (sha !== f.sha256) modified.push(f.path);
  }
  const settingsPlan = await planSettingsRemoval(dir, record.settings);
  const rulesRemoved = settingsPlan.kind === 'none' ? 0 : (record.settings?.added.length ?? 0);
  const codexHooksPlan = await planCodexHooksRemoval(dir, record.codexHooks);
  // Codex: take the block out of AGENTS.md; a file init created and left blank goes
  let agentsMdPlan: { readonly kind: 'none' } | { readonly kind: 'write'; readonly text: string } | { readonly kind: 'delete' } = { kind: 'none' };
  const agentsMd = record.agentsMd ?? null;
  if (agentsMd !== null) {
    const current = await readFile(abs(dir, agentsMd.path), 'utf8').catch(() => null);
    if (current !== null) {
      const next = removeAgentsBlock(current);
      if (agentsMd.created && next.trim() === '') agentsMdPlan = { kind: 'delete' };
      else if (next !== current) agentsMdPlan = { kind: 'write', text: next };
    }
  }
  const project = await readProject(dir, o.pkg.edition.name);
  const git = project.git;

  const changes = new FileChanges(dir);
  let excludeBefore: string | null | undefined; // undefined = not touched
  const check = (): void => {
    if (o.signal.aborted) throw new MaestroError('INTERRUPTED', 'Interrupted — nothing was removed');
  };
  try {
    for (const rel of present) {
      check();
      await changes.remove(rel);
    }
    if (settingsPlan.kind === 'write') await changes.writeText(record.settings?.path ?? '', settingsPlan.text);
    if (settingsPlan.kind === 'delete' && record.settings) await changes.remove(record.settings.path);
    if (codexHooksPlan.kind === 'write' && record.codexHooks) await changes.writeText(record.codexHooks.path, codexHooksPlan.text);
    if (codexHooksPlan.kind === 'delete' && record.codexHooks) await changes.remove(record.codexHooks.path);
    if (agentsMd !== null && agentsMdPlan.kind === 'write') await changes.writeText(agentsMd.path, agentsMdPlan.text);
    if (agentsMd !== null && agentsMdPlan.kind === 'delete') await changes.remove(agentsMd.path);
    const touched = [
      ...present,
      ...(settingsPlan.kind === 'delete' && record.settings ? [record.settings.path] : []),
      ...(codexHooksPlan.kind === 'delete' && record.codexHooks ? [record.codexHooks.path] : []),
    ];
    const emptied = [...new Set(touched.flatMap(folders))].sort((a, b) => b.length - a.length);
    for (const folder of emptied) {
      if (inAgentDir(folder)) await changes.removeDirIfEmpty(folder);
    }
    check();
    await changes.removeDir(MAESTROKIT_DIR);
    if (git !== null) {
      excludeBefore = await readFile(git.excludePath, 'utf8').catch(() => null);
      if (excludeBefore !== null) await writeFile(git.excludePath, removeExcludeBlock(excludeBefore));
    }
    check();
    await changes.commit();
  } catch (error) {
    const failed = await changes.rollback();
    if (git !== null && typeof excludeBefore === 'string') {
      const text = excludeBefore;
      await writeFile(git.excludePath, text).catch(() => failed.push(git.excludePath));
    }
    if (error instanceof MaestroError && error.code === 'INTERRUPTED' && failed.length === 0) throw error;
    throw new MaestroError('WRITE_FAILED', 'Uninstall failed — the previous files were restored', {
      paths: failed,
      ...(failed.length > 0 ? { hint: 'These could not be restored; fix them by hand.' } : {}),
      cause: error,
    });
  }

  // only when a block was really there (step 5 F4)
  const excludeRemoved = typeof excludeBefore === 'string' && removeExcludeBlock(excludeBefore) !== excludeBefore;
  const parts = [plural(present.length, 'file'), `${MAESTROKIT_DIR}/`, ...(excludeRemoved ? ['exclude block'] : []), plural(rulesRemoved, 'command rule')];
  const lines = [`${symbols.success} ${o.pkg.edition.name} removed`, `  ${parts.join(' · ')}`, ...modified.map((p) => `  removed although you changed it: ${p}`)];
  o.io.stdout.write(`${lines.join('\n')}\n`);
  return { files: present.length, modified, rulesRemoved, excludeRemoved };
}
