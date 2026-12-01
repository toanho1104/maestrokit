import { copyFile, cp, mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stringify } from 'yaml';
import { planSettings } from '../core/claude-settings.js';
import { MaestroError } from '../core/errors.js';
import { upsertExcludeBlock } from '../core/git-exclude.js';
import { sha256File } from '../core/hash.js';
import {
  abs,
  computeInstallSet,
  excludeEntries as excludeEntriesFor,
  exists,
  MAESTROKIT_DIR,
  NO_GIT_WARNING,
  plural,
  stackLabel,
} from '../core/install-set.js';
import type { PackageInfo } from '../core/package.js';
import { DEFAULT_CONFIG } from '../core/schemas/config.js';
import type { InstallRecord } from '../core/schemas/record.js';
import { runTransaction, type StagedItem } from '../core/transaction.js';
import { symbols, type Io } from '../lib/output.js';

export interface InitOptions {
  readonly cwd: string;
  readonly io: Io;
  readonly signal: AbortSignal;
  readonly pkg: PackageInfo;
  /** Content tree to install from (plan P1); default = the package root. */
  readonly contentRoot?: string;
  readonly now?: () => Date;
}

export interface InitSummary {
  readonly stack: { readonly id: string; readonly variant: string } | null;
  readonly counts: { readonly commands: number; readonly agents: number; readonly skills: number };
  readonly warnings: readonly string[];
  /** Exclude file written, or null without git. */
  readonly excludePath: string | null;
}

export const DONE_LINE = 'Done. Type `/mk-feat <description>` to start.';
export { NO_GIT_WARNING };

/** `maestrokit init`: installs the toolkit into the current folder (BR1–BR11). */
export async function runInit(o: InitOptions): Promise<InitSummary> {
  const dir = o.cwd;
  const now = o.now ?? (() => new Date());
  if (await exists(abs(dir, MAESTROKIT_DIR))) {
    throw new MaestroError('ALREADY_INSTALLED', 'maestrokit is already installed here', {
      hint: 'Nothing was changed.',
    });
  }
  if (o.signal.aborted) throw new MaestroError('INTERRUPTED', 'Interrupted — nothing was installed');

  const set = await computeInstallSet(dir, o.contentRoot ?? o.pkg.root);
  const { project, stack, items, stackSource } = set;

  const collisions: string[] = [];
  for (const item of items) {
    if (await exists(abs(dir, item.target))) collisions.push(item.kind === 'skill' ? `${item.target}/` : item.target);
  }
  if (collisions.length > 0) {
    throw new MaestroError('PATH_COLLISION', 'These files already exist:', {
      paths: collisions,
      hint: 'Move or rename them, then run maestrokit init again. Nothing was changed.',
    });
  }

  const warnings: string[] = [...set.warnings];
  if (project.git === null) warnings.push(NO_GIT_WARNING);

  const settingsPlan = await planSettings(dir, set.allow);
  if (settingsPlan.kind === 'skip') warnings.push(settingsPlan.warning);
  const settingsAbs = abs(dir, settingsPlan.path);

  const configText = stringify(DEFAULT_CONFIG);
  const excludeEntries = excludeEntriesFor(project, items, settingsPlan.path);
  const files = set.files.map((f) => ({ path: f.path, sha256: f.sha256 }));
  const record: InstallRecord = {
    recordVersion: 1,
    packageVersion: o.pkg.version,
    installedAt: now().toISOString(),
    stack: stack === null ? null : { id: stack.id, variant: stack.variant },
    files,
    excludeEntries,
    settings:
      settingsPlan.kind === 'skip'
        ? null
        : {
            path: settingsPlan.path,
            created: settingsPlan.kind === 'write' && settingsPlan.before === null,
            added: settingsPlan.kind === 'write' ? settingsPlan.added : [],
          },
  };
  const configRel = `${MAESTROKIT_DIR}/config.yml`;

  const staged: StagedItem[] = [
    ...items.map((item): StagedItem => ({
      target: item.target,
      write: (dest) => (item.kind === 'skill' ? cp(item.source, dest, { recursive: true }) : copyFile(item.source, dest)),
    })),
    {
      // Placed last: its presence means "installed" (P4).
      target: MAESTROKIT_DIR,
      write: async (dest) => {
        await mkdir(dest, { recursive: true });
        await writeFile(path.join(dest, 'config.yml'), configText);
        if (stackSource !== undefined) await copyFile(stackSource, path.join(dest, 'stack.yaml'));
        const withConfig = { ...record, files: [...record.files] };
        withConfig.files.push({ path: configRel, sha256: await sha256File(path.join(dest, 'config.yml')) });
        withConfig.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
        await writeFile(path.join(dest, 'install.json'), `${JSON.stringify(withConfig, null, 2)}\n`);
      },
    },
  ];

  let excludeBefore: string | null = null;
  let createdExcludeDir: string | undefined;
  let excludeTouched = false; // set only once the old content is known and the write starts (F1)
  const git = project.git;
  let settingsTouched = false;
  const claudeDirExisted = await exists(abs(dir, '.claude'));
  const writeExclude = async (): Promise<void> => {
    if (git === null || excludeEntries === null) return;
    try {
      excludeBefore = await readFile(git.excludePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    createdExcludeDir = await mkdir(path.dirname(git.excludePath), { recursive: true });
    excludeTouched = true;
    await writeFile(git.excludePath, upsertExcludeBlock(excludeBefore ?? '', excludeEntries));
  };
  const restoreExclude = async (): Promise<void> => {
    if (git === null) return;
    if (!excludeTouched) return; // nothing was written (F1)
    if (excludeBefore !== null) {
      await writeFile(git.excludePath, excludeBefore);
      return;
    }
    await rm(git.excludePath, { force: true });
    // Remove only the folders this run created (e.g. .git/info/), innermost first, never recursively (F3).
    if (createdExcludeDir === undefined) return;
    for (let dir = path.dirname(git.excludePath); ; dir = path.dirname(dir)) {
      await rmdir(dir).catch(() => undefined);
      if (dir === createdExcludeDir || path.dirname(dir) === dir) break;
    }
  };
  await runTransaction(dir, staged, o.signal, {
    afterPlace: async () => {
      await writeExclude();
      if (settingsPlan.kind !== 'write') return;
      settingsTouched = true; // spec init-allowlist BR7
      await mkdir(path.dirname(settingsAbs), { recursive: true });
      await writeFile(settingsAbs, settingsPlan.text);
    },
    onRollback: async () => {
      if (settingsTouched && settingsPlan.kind === 'write') {
        if (settingsPlan.before === null) {
          await rm(settingsAbs, { force: true });
          if (!claudeDirExisted) await rmdir(path.dirname(settingsAbs)).catch(() => undefined); // only when empty
        } else await writeFile(settingsAbs, settingsPlan.before);
      }
      await restoreExclude();
    },
    ...(git === null ? {} : { rollbackTarget: git.excludePath }),
  });

  const counts = {
    commands: items.filter((i) => i.kind === 'command').length,
    agents: items.filter((i) => i.kind === 'agent').length,
    skills: items.filter((i) => i.kind === 'skill').length,
  };
  for (const w of warnings) o.io.stderr.write(`${symbols.warning} ${w}\n`);
  o.io.stdout.write(
    [
      `${symbols.success} maestrokit ${o.pkg.version} installed`,
      `  Stack: ${stackLabel(stack)}`,
      `  ${plural(counts.commands, 'command')} · ${plural(counts.agents, 'agent')} · ${plural(counts.skills, 'skill')}`,
      ...(settingsPlan.kind === 'write' ? [`  ${plural(settingsPlan.added.length, 'command rule')} added to ${settingsPlan.path}`] : []),
      DONE_LINE,
      '',
    ].join('\n'),
  );
  return { stack: record.stack, counts, warnings, excludePath: git?.excludePath ?? null };
}
