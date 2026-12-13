import { copyFile, cp, mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isCancel, multiselect } from '@clack/prompts';
import { execa } from 'execa';
import { stringify } from 'yaml';
import { agentAllowLines, checkAgents, suggestAgent, type AgentId } from '../agents.js';
import type { Edition } from '../edition.js';
import { AGENTS_MD, upsertAgentsBlock } from '../agents-md.js';
import { CODEX_HOOKS_PATH, planCodexHooks, type CodexHooksPlan } from '../codex-hooks.js';
import { HOOKS_DIR, planSettings, type SettingsPlan } from '../claude-settings.js';
import { countSourceFiles } from '../code-map.js';
import { MaestroError } from '../errors.js';
import { upsertExcludeBlock } from '../git-exclude.js';
import { sha256File } from '../hash.js';
import {
  abs,
  computeInstallSet,
  countKind,
  excludeEntries as excludeEntriesFor,
  exists,
  MAESTROKIT_DIR,
  plural,
  STEPS_DIR,
} from '../install-set.js';
import type { PackageInfo } from '../package.js';
import { DEFAULT_CONFIG } from '../schemas/config.js';
import type { InstallRecord } from '../schemas/record.js';
import { readProject } from '../project.js';
import { isFolderKind } from '../select.js';
import { runTransaction, type StagedItem } from '../transaction.js';
import { isInteractive, symbols, type Io } from '../lib/output.js';
import { chooseLearn, runLearnStep, suggestionLine, type LearnMode } from './learn-step.js';

export interface InitOptions {
  readonly cwd: string;
  readonly io: Io;
  readonly signal: AbortSignal;
  readonly pkg: PackageInfo;
  /** Content tree to install from; default = the package root. */
  readonly contentRoot?: string;
  readonly now?: () => Date;
  /** Agents to install for; default Claude Code. */
  readonly agents?: readonly AgentId[];
  /** Learn step after the install; undefined → ask in a terminal, else skip. */
  readonly learn?: LearnMode;
}

export interface InitSummary {
  readonly stack: { readonly id: string; readonly variant: string } | null;
  readonly counts: { readonly commands: number; readonly agents: number; readonly skills: number; readonly rules: number };
  readonly warnings: readonly string[];
  /** Exclude file written, or null without git. */
  readonly excludePath: string | null;
}

/** The "Done" lines of init: what to type to start a flow in each agent. */
export const doneLine = (edition: Edition, agent: AgentId): string => {
  if (edition.startCommand === null) return `Done. Open ${agent === 'codex' ? 'Codex' : 'Claude Code'} in this folder and say what you want to build.`;
  const typed = `${agent === 'codex' ? '$' : '/'}${edition.startCommand} <description>`;
  const where = agent === 'antigravity' ? ' in Antigravity' : agent === 'cursor' ? ' in Cursor' : '';
  return `Done. Type \`${typed}\`${where} to start.`;
};
export const agentsMdTrackedWarning = (name: string): string => `${AGENTS_MD} is tracked by git — the ${name} block shows in your diff`;

/** True when git tracks the file (its change shows in the user's diff). */
async function trackedByGit(dir: string, rel: string): Promise<boolean> {
  const r = await execa('git', ['ls-files', '--error-unmatch', '--', rel], { cwd: dir, reject: false, timeout: 10_000 });
  return r.exitCode === 0;
}

/**
 * `init` without `--agent`: asks in a terminal (default from the project's signs), else Claude Code.
 * Cancel → INTERRUPTED, nothing installed.
 */
const AGENT_OPTIONS: readonly { value: AgentId; label: string }[] = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex (experimental)' },
  { value: 'antigravity', label: 'Antigravity (experimental)' },
  { value: 'cursor', label: 'Cursor (experimental)' },
];

export async function chooseAgents(io: Io, edition: Edition): Promise<AgentId[]> {
  if (!isInteractive(io)) return ['claude'];
  const suggested = suggestAgent({
    claudeDir: await exists(abs(io.cwd, '.claude')),
    agentsMd: await exists(abs(io.cwd, AGENTS_MD)),
    codexDir: await exists(abs(io.cwd, '.codex')),
    cursorDir: await exists(abs(io.cwd, '.cursor')),
  });
  const initial: AgentId = edition.agents.includes(suggested) ? suggested : 'claude'; // an edition may not offer the suggested agent
  for (;;) {
    const answer = await multiselect<AgentId>({
      message: `Install ${edition.name} for which coding agents?`,
      options: AGENT_OPTIONS.filter((option) => edition.agents.includes(option.value)),
      initialValues: [initial],
      required: true,
    });
    if (isCancel(answer)) throw new MaestroError('INTERRUPTED', 'Interrupted — nothing was installed');
    const checked = checkAgents(answer, edition);
    if ('agents' in checked) return checked.agents;
    io.stderr.write(`${symbols.error} ${checked.error}\n`);
  }
}

/** `init` needs git (BR1): checked before any prompt or file read of the install. */
export async function assertGitRepo(dir: string, name: string): Promise<void> {
  if ((await readProject(dir, name)).git === null) {
    throw new MaestroError('NOT_A_GIT_REPO', `${name} needs a git repository — run \`git init\` first`, { hint: 'Nothing was installed.' });
  }
}

/** An edition with `gitInit` starts a repository in a folder without one; no git binary → a plain hint, nothing written. */
async function ensureGitRepo(dir: string, io: Io, edition: Edition): Promise<void> {
  if (edition.gitInit !== true || (await readProject(dir, edition.name)).git !== null) return;
  const version = await execa('git', ['--version'], { cwd: dir, reject: false, timeout: 10_000 });
  if (version.failed || version.exitCode !== 0) {
    throw new MaestroError('NOT_A_GIT_REPO', 'Git is not installed — install Git first (https://git-scm.com/downloads)', { hint: 'Nothing was installed.' });
  }
  const init = await execa('git', ['init'], { cwd: dir, reject: false, timeout: 30_000 });
  if (init.failed || init.exitCode !== 0) {
    throw new MaestroError('NOT_A_GIT_REPO', 'Could not start a git repository here', { hint: 'Nothing was installed.', cause: init.stderr });
  }
  io.stdout.write(`${symbols.success} No git here, so ran git init\n`);
}

/** `<name> init`: installs the toolkit into the current folder. */
export async function runInit(o: InitOptions): Promise<InitSummary> {
  const dir = o.cwd;
  const edition = o.pkg.edition;
  const name = edition.name;
  const now = o.now ?? (() => new Date());
  if (await exists(abs(dir, MAESTROKIT_DIR))) {
    throw new MaestroError('ALREADY_INSTALLED', `${name} is already installed here`, {
      hint: `Nothing was changed. To change the agents: ${name} update --agent <agents>.`,
    });
  }
  if (o.signal.aborted) throw new MaestroError('INTERRUPTED', 'Interrupted — nothing was installed');

  await ensureGitRepo(dir, o.io, edition);
  await assertGitRepo(dir, name);
  const agents: readonly AgentId[] = o.agents ?? ['claude'];
  const claude = agents.includes('claude');
  const set = await computeInstallSet(dir, o.contentRoot ?? o.pkg.root, name, agents, [], undefined, edition.flowTools, edition.flows);
  const { project, items } = set;

  const collisions: string[] = [];
  for (const item of items) {
    if (await exists(abs(dir, item.target))) collisions.push(isFolderKind(item.kind) ? `${item.target}/` : item.target);
  }
  if (collisions.length > 0) {
    throw new MaestroError('PATH_COLLISION', 'These files already exist:', {
      paths: collisions,
      hint: `Move or rename them, then run ${name} init again. Nothing was changed.`,
    });
  }

  const warnings: string[] = [];

  const settingsPlan: SettingsPlan | null = claude ? await planSettings(dir, set.allow, set.hooks) : null;
  if (settingsPlan?.kind === 'skip') warnings.push(settingsPlan.warning);
  const settingsAbs = settingsPlan === null ? '' : abs(dir, settingsPlan.path);
  const codexHooksPlan: CodexHooksPlan | null = set.codexHooks.length > 0 ? await planCodexHooks(dir, set.codexHooks) : null;
  if (codexHooksPlan?.kind === 'skip') warnings.push(codexHooksPlan.warning);
  const codexHooksCreated = codexHooksPlan?.kind === 'write' && codexHooksPlan.before === null;
  const codexHooksAbs = abs(dir, CODEX_HOOKS_PATH);

  // Codex: the always-on rule as a marked block in AGENTS.md (created when missing)
  const agentsMdAbs = abs(dir, AGENTS_MD);
  let agentsMdBefore: string | null = null;
  if (set.agentsMdBody !== null) {
    try {
      agentsMdBefore = await readFile(agentsMdAbs, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (agentsMdBefore !== null && project.git !== null && (await trackedByGit(dir, AGENTS_MD))) warnings.push(agentsMdTrackedWarning(name));
  }
  const agentsMdCreated = set.agentsMdBody !== null && agentsMdBefore === null;

  // no `commands:`: a flow's step 0 or shallow learn fills them
  const configText = stringify(DEFAULT_CONFIG);
  const excludeEntries = excludeEntriesFor(project, items, settingsPlan?.path ?? null, [...(agentsMdCreated ? [AGENTS_MD] : []), ...(codexHooksCreated ? [CODEX_HOOKS_PATH] : [])]);
  const files = set.files.map((f) => ({ path: f.path, sha256: f.sha256 }));
  const record: InstallRecord = {
    recordVersion: 1,
    packageVersion: o.pkg.version,
    installedAt: now().toISOString(),
    stack: null,
    files,
    excludeEntries,
    ...(settingsPlan === null
      ? {}
      : {
          settings:
            settingsPlan.kind === 'skip'
              ? null
              : {
                  path: settingsPlan.path,
                  created: settingsPlan.kind === 'write' && settingsPlan.before === null,
                  added: settingsPlan.kind === 'write' ? settingsPlan.added : [],
                },
        }),
    agents: [...agents],
    ...(codexHooksPlan === null || codexHooksPlan.kind === 'skip' ? {} : { codexHooks: { path: CODEX_HOOKS_PATH, created: codexHooksCreated } }),
    ...(set.agentsMdBody === null ? {} : { agentsMd: { path: AGENTS_MD, created: agentsMdCreated } }),
  };
  const configRel = `${MAESTROKIT_DIR}/config.yml`;

  /** Writes the set files of a target (a folder, or one file) into `dest`. */
  const writeSetFiles = async (target: string, dest: string, single: boolean): Promise<void> => {
    for (const f of set.files) {
      if (single ? f.path !== target : !f.path.startsWith(`${target}/`)) continue;
      const out = single ? dest : path.join(dest, ...f.path.slice(target.length + 1).split('/'));
      await mkdir(path.dirname(out), { recursive: true });
      if (f.text !== undefined) await writeFile(out, f.text);
      else if (f.source !== undefined) await copyFile(f.source, out);
    }
  };

  const staged: StagedItem[] = [
    ...items.map((item): StagedItem => ({
      target: item.target,
      write: async (dest) => {
        if (item.kind === 'codex-skill' || item.kind === 'antigravity-skill' || item.kind === 'cursor-skill') return writeSetFiles(item.target, dest, false);
        if (item.kind === 'codex-file' || item.kind === 'codex-agent' || item.kind === 'antigravity-agent' || item.kind === 'cursor-agent') return writeSetFiles(item.target, dest, true);
        if (item.kind !== 'skill') return copyFile(item.source, dest);
        await cp(item.source, dest, { recursive: true });
        for (const f of set.files) {
          if (f.text !== undefined && f.path.startsWith(`${item.target}/`)) {
            await writeFile(path.join(dest, ...f.path.slice(item.target.length + 1).split('/')), f.text);
          }
        }
      },
    })),
    {
      // Placed last: its presence means "installed".
      target: MAESTROKIT_DIR,
      write: async (dest) => {
        await mkdir(dest, { recursive: true });
        await writeFile(path.join(dest, 'config.yml'), configText);
        await writeSetFiles(STEPS_DIR, path.join(dest, 'steps'), false);
        await writeSetFiles(HOOKS_DIR, path.join(dest, 'hooks'), false);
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
  let agentsMdTouched = false;
  let codexHooksTouched = false;
  const codexDirExisted = await exists(abs(dir, '.codex'));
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
  await runTransaction(dir, staged, o.signal, name, {
    afterPlace: async () => {
      await writeExclude();
      if (set.agentsMdBody !== null) {
        agentsMdTouched = true;
        await writeFile(agentsMdAbs, upsertAgentsBlock(agentsMdBefore ?? '', set.agentsMdBody));
      }
      if (codexHooksPlan?.kind === 'write') {
        codexHooksTouched = true;
        await mkdir(path.dirname(codexHooksAbs), { recursive: true });
        await writeFile(codexHooksAbs, codexHooksPlan.text);
      }
      if (settingsPlan?.kind !== 'write') return;
      settingsTouched = true;
      await mkdir(path.dirname(settingsAbs), { recursive: true });
      await writeFile(settingsAbs, settingsPlan.text);
    },
    onRollback: async () => {
      if (agentsMdTouched) {
        if (agentsMdBefore === null) await rm(agentsMdAbs, { force: true });
        else await writeFile(agentsMdAbs, agentsMdBefore);
      }
      if (codexHooksTouched && codexHooksPlan?.kind === 'write') {
        if (codexHooksPlan.before === null) {
          await rm(codexHooksAbs, { force: true });
          if (!codexDirExisted) await rmdir(path.dirname(codexHooksAbs)).catch(() => undefined); // only when empty
        } else await writeFile(codexHooksAbs, codexHooksPlan.before);
      }
      if (settingsTouched && settingsPlan?.kind === 'write') {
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
    commands: countKind(items, 'command'),
    agents: countKind(items, 'agent'),
    skills: countKind(items, 'skill'),
    rules: countKind(items, 'rule'),
  };
  const codex = agents.includes('codex');
  const antigravity = agents.includes('antigravity');
  const cursor = agents.includes('cursor');
  const several = agents.length > 1;
  const doneLines = [
    ...(claude ? [doneLine(edition, 'claude')] : []),
    ...(codex ? [doneLine(edition, 'codex')] : []),
    ...(antigravity ? [doneLine(edition, 'antigravity')] : []),
    ...(cursor ? [doneLine(edition, 'cursor')] : []),
  ];
  // a chat edition (no start command) learns by itself and ends with its Done line, after the learn step
  const chat = edition.startCommand === null;
  // no --learn and no terminal: the learn step is skipped without a question, so the install names the suggested stack skills
  const suggestion = !chat && o.learn === undefined && !isInteractive(o.io) ? await suggestionLine(o.cwd, o.contentRoot ?? o.pkg.root, edition) : null;
  const claudeCounts = `${plural(counts.commands, 'command')} · ${plural(counts.agents, 'agent')} · ${plural(counts.skills, 'skill')} · ${plural(counts.rules, 'rule')}`;
  const codexCounts = edition.flowTools
    ? `Codex (experimental): ${plural(countKind(items, 'codex-agent'), 'agent')} · ${plural(set.codexHooks.length, 'hook')} · ${plural(countKind(items, 'codex-skill'), 'skill')}`
    : `Codex: ${plural(countKind(items, 'codex-skill'), 'skill')} · ${plural(countKind(items, 'codex-file'), 'rules file')}`;
  const antigravityLines = antigravity
    ? [`  Antigravity: ${plural(countKind(items, 'antigravity-skill'), 'skill')} · ${plural(countKind(items, 'antigravity-agent'), 'subagent')}`, ...agentAllowLines(['antigravity'], set.prefixes)]
    : [];
  const cursorLines = cursor
    ? [`  Cursor: ${plural(countKind(items, 'cursor-skill'), 'skill')} · ${plural(countKind(items, 'cursor-agent'), 'subagent')}`, ...agentAllowLines(['cursor'], set.prefixes)]
    : [];
  for (const w of warnings) o.io.stderr.write(`${symbols.warning} ${w}\n`);
  o.io.stdout.write(
    [
      `${symbols.success} ${name} ${o.pkg.version} installed`,
      ...(claude ? [`  ${several ? 'Claude Code: ' : ''}${claudeCounts}`] : []),
      ...(settingsPlan?.kind === 'write' ? [`  ${plural(settingsPlan.added.length, 'command rule')} added to ${settingsPlan.path}`] : []),
      ...(codex ? [`  ${codexCounts}`] : []),
      ...(set.codexHooks.length > 0 ? [`  In Codex, open /hooks and trust the two ${name} hooks once.`] : []),
      ...antigravityLines,
      ...cursorLines,
      `  ${String(set.stepFiles)} step files in ${STEPS_DIR}/`,
      ...(suggestion === null ? [] : [suggestion]),
      ...(chat ? [] : doneLines),
      '',
    ].join('\n'),
  );
  // the learn step (BR3, BR4): never undoes the install
  const learn = o.learn ?? (chat ? 'shallow' : isInteractive(o.io) ? await chooseLearn(o.io, await countSourceFiles(o.cwd), edition) : 'skip');
  await runLearnStep({ cwd: o.cwd, io: o.io, signal: o.signal, pkg: o.pkg, agents, mode: learn, ...(o.contentRoot === undefined ? {} : { contentRoot: o.contentRoot }) });
  if (chat) o.io.stdout.write(`${doneLines.join('\n')}\n`);
  return { stack: null, counts, warnings, excludePath: git?.excludePath ?? null };
}
