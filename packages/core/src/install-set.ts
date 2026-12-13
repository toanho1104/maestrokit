import { lstat, readdir, readFile } from 'node:fs/promises';
import { glob } from 'tinyglobby';
import path from 'node:path';
import { loadCatalog } from './catalog.js';
import type { AgentId } from './agents.js';
import { allowPrefixes, allowRules, flowGuardHooks, HOOKS_DIR, type HookSpec } from './claude-settings.js';
import { codexGuardHooks, type CodexHookSpec } from './codex-hooks.js';
import { readConfig } from './config.js';
import type { FlowSelect } from './agent-text.js';
import { CODEX_AGENTS_DIR, CODEX_FLOW_NOTE, CODEX_RULES_PATH, CODEX_SKILLS_DIR, codexAgentToml, codexRulesText, codexSkillFromSource, codexStepText, OPENAI_YAML, OPENAI_YAML_PATH, STEPS_DIR, stripCodexNotes, type CodexSourceKind } from './codex.js';

export { STEPS_DIR };
import { ANTIGRAVITY_AGENTS_DIR, ANTIGRAVITY_SKILLS_DIR, antigravityAgentText, antigravitySkillFromSource, antigravityStepText } from './antigravity.js';
import { CURSOR_AGENTS_DIR, CURSOR_SKILLS_DIR, cursorAgentText, cursorSkillFromSource, cursorStepText } from './cursor.js';
import { splitFrontmatter } from './frontmatter.js';
import { escapeGitPattern } from './git-exclude.js';
import { sha256File, sha256Text } from './hash.js';
import { readProject, readPubspec, type Project } from './project.js';
import { detectPackageManager } from './package-manager.js';
import type { Commands } from './schemas/config.js';
import { isFolderKind, selectInstall, type InstallItem, type InstallKind } from './select.js';
import { installedSkillText } from './skill-frontmatter.js';

export const MAESTROKIT_DIR = '.maestrokit';
export const RECORD_PATH = `${MAESTROKIT_DIR}/install.json`;
export const CONFIG_PATH = `${MAESTROKIT_DIR}/config.yml`;

/** `1 skill`, `2 skills`. */
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Project-relative POSIX → absolute. */
export const abs = (root: string, rel: string): string => path.join(root, ...rel.split('/'));

export async function exists(p: string): Promise<boolean> {
  try {
    await lstat(p);
    return true;
  } catch {
    return false; // ENOENT, or ENOTDIR when a parent is a file: the target can still be tried
  }
}

/** Files under a folder, folder-relative POSIX, sorted. */
export async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
}

/** One file the package installs: project-relative target, sha256 of the installed content, and `source` or `text` (never neither). */
export interface SetFile {
  readonly path: string;
  /** Absolute file copied as is; absent for generated files (`text` only). */
  readonly source?: string;
  readonly sha256: string;
  /** Installed content when it differs from `source` (a skill's SKILL.md with trimmed frontmatter, every generated Codex file). */
  readonly text?: string;
}

/** The rule installed as the AGENTS.md block for Codex (always on) instead of a skill. */
const AGENTS_MD_RULE = 'mk-ask';
/** Flow editions: the assistant rule goes into the AGENTS.md block too. */
const ASSISTANT_RULE = 'mk-assistant';

/** What `init` would install in `dir` now. */
export interface InstallSet {
  readonly project: Project;
  readonly items: InstallItem[];
  /** every file of `items` plus the step files, sorted by path (not config.yml, not install.json) */
  readonly files: SetFile[];
  /** how many of `files` are under `.maestrokit/steps/` */
  readonly stepFiles: number;
  /** config.yml `commands` the allow rules came from (given, else config.yml's, else none) */
  readonly commands: Commands;
  /** `Bash(<prefix>:*)` rules for `.claude/settings.local.json` */
  readonly allow: string[];
  /** the command prefixes behind `allow` (Antigravity, Cursor: printed for their Settings) */
  readonly prefixes: string[];
  readonly agents: readonly AgentId[];
  /** Hook entries for `.claude/settings.local.json` (the guard script's), empty without `flowTools` or Claude Code. */
  readonly hooks: HookSpec[];
  /** Hook entries for `.codex/hooks.json` (the guard script's), empty without `flowTools` or Codex. */
  readonly codexHooks: CodexHookSpec[];
  /** Body of the AGENTS.md block (Codex, Antigravity, Cursor), or null without them. */
  readonly agentsMdBody: string | null;
}

const byPath = <T extends { path: string }>(a: T, b: T): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

const posix = (root: string, file: string): string => path.relative(root, file).split(path.sep).join('/');
const baseName = (target: string): string => path.posix.basename(target, '.md');

/** Codex skill items made from the Claude Code items (same sources), sorted by target; mk-ask is left for AGENTS.md, mk-rules and mk-tester are step files. */
function codexItems(claude: readonly InstallItem[]): { item: InstallItem; from: CodexSourceKind }[] {
  const out: { item: InstallItem; from: CodexSourceKind }[] = [];
  const add = (from: CodexSourceKind, name: string, source: string): void => {
    out.push({ item: { source, target: `${CODEX_SKILLS_DIR}/${name}`, kind: 'codex-skill' }, from });
  };
  for (const i of claude) {
    if (i.kind === 'command') add('flow', baseName(i.target), i.source);
    else if (i.kind === 'skill') add('skill', path.posix.basename(i.target), i.source);
  }
  return out.sort((a, b) => (a.item.target < b.item.target ? -1 : a.item.target > b.item.target ? 1 : 0));
}

const textFile = (p: string, text: string): SetFile => ({ path: p, sha256: sha256Text(text), text });

/** Files of one Codex skill: SKILL.md generated, references copied, agents/openai.yaml. */
async function codexSkillFiles(contentRoot: string, item: InstallItem, from: CodexSourceKind, flows?: FlowSelect): Promise<SetFile[]> {
  const name = path.posix.basename(item.target);
  const files: SetFile[] = [textFile(`${item.target}/${OPENAI_YAML_PATH}`, OPENAI_YAML)];
  const skillMd = from === 'skill' ? abs(item.source, 'SKILL.md') : item.source;
  files.push(textFile(`${item.target}/SKILL.md`, codexSkillFromSource(from, name, await readFile(skillMd, 'utf8'), posix(contentRoot, skillMd), flows)));
  if (from === 'skill') {
    for (const rel of await filesUnder(item.source)) {
      if (rel === 'SKILL.md') continue;
      const source = abs(item.source, rel);
      files.push({ path: `${item.target}/${rel}`, source, sha256: await sha256File(source) });
    }
  }
  return files;
}

/** An agent with real subagents (Antigravity, Cursor): its folders, kinds and text makers. */
interface SubagentTarget {
  readonly id: 'antigravity' | 'cursor';
  readonly skillsDir: string;
  readonly agentsDir: string;
  readonly skillKind: InstallKind;
  readonly agentKind: InstallKind;
  readonly skillText: (kind: 'flow' | 'skill', name: string, text: string, file: string, flows?: FlowSelect) => string;
  readonly agentText: (name: string, text: string, file: string) => string;
  readonly stepText: (text: string, file: string) => string;
}

const SUBAGENT_TARGETS: readonly SubagentTarget[] = [
  {
    id: 'antigravity', skillsDir: ANTIGRAVITY_SKILLS_DIR, agentsDir: ANTIGRAVITY_AGENTS_DIR, skillKind: 'antigravity-skill', agentKind: 'antigravity-agent',
    skillText: antigravitySkillFromSource, agentText: antigravityAgentText, stepText: antigravityStepText,
  },
  {
    id: 'cursor', skillsDir: CURSOR_SKILLS_DIR, agentsDir: CURSOR_AGENTS_DIR, skillKind: 'cursor-skill', agentKind: 'cursor-agent',
    skillText: cursorSkillFromSource, agentText: cursorAgentText, stepText: cursorStepText,
  },
];

/** Files of one skill of a subagent target: SKILL.md generated, a stack skill's other files copied. */
async function targetSkillFiles(t: SubagentTarget, contentRoot: string, source: string, target: string, kind: 'flow' | 'skill', flows?: FlowSelect): Promise<SetFile[]> {
  const name = path.posix.basename(target);
  const skillMd = kind === 'skill' ? abs(source, 'SKILL.md') : source;
  const files: SetFile[] = [textFile(`${target}/SKILL.md`, t.skillText(kind, name, await readFile(skillMd, 'utf8'), posix(contentRoot, skillMd), flows))];
  if (kind === 'skill') {
    for (const rel of await filesUnder(source)) {
      if (rel === 'SKILL.md') continue;
      const file = abs(source, rel);
      files.push({ path: `${target}/${rel}`, source: file, sha256: await sha256File(file) });
    }
  }
  return files;
}

/** Lists the files of the package's content tree for this project and these agents. */
export async function computeInstallSet(
  dir: string,
  contentRoot: string,
  name: string,
  agents: readonly AgentId[] = ['claude'],
  extraSkills: readonly string[] = [],
  commands?: Commands,
  flowTools = false,
  flows?: FlowSelect,
): Promise<InstallSet> {
  const project = await readProject(dir, name);
  await readPubspec(dir, name); // an invalid pubspec.yaml stops the install (INVALID_MANIFEST)
  // allowed commands: the given commands, else config.yml's, else none (a flow's step 0 or shallow learn adds them)
  const scripts = Object.keys((project.manifest as { scripts?: Record<string, unknown> } | null)?.scripts ?? {});
  const cmds = commands ?? (await readConfig(dir)).commands ?? {};
  const manager = await detectPackageManager(dir);
  const prefixes = allowPrefixes(cmds, scripts, manager, name);
  const catalog = await loadCatalog(contentRoot);
  const claudeItems = selectInstall(catalog, extraSkills);

  const items: InstallItem[] = [];
  const files: SetFile[] = [];
  if (agents.includes('claude')) {
    items.push(...claudeItems);
    for (const item of claudeItems) {
      if (item.kind === 'skill') {
        for (const rel of await filesUnder(item.source)) {
          const source = abs(item.source, rel);
          const target = `${item.target}/${rel}`;
          if (rel === 'SKILL.md') {
            const text = installedSkillText(await readFile(source, 'utf8'), posix(contentRoot, source));
            files.push({ path: target, source, sha256: sha256Text(text), text });
          } else files.push({ path: target, source, sha256: await sha256File(source) });
        }
      } else {
        files.push({ path: item.target, source: item.source, sha256: await sha256File(item.source) });
      }
    }
  }
  // hook scripts (`hooks/*.mjs` → `.maestrokit/hooks/`, run by Claude Code's or Codex's hooks): flow editions
  const hooks: HookSpec[] = [];
  const codexHooks: CodexHookSpec[] = [];
  if (flowTools && (agents.includes('claude') || agents.includes('codex'))) {
    for (const rel of (await glob(['hooks/*.mjs'], { cwd: contentRoot, onlyFiles: true })).sort()) {
      const source = abs(contentRoot, rel);
      const target = `${HOOKS_DIR}/${path.posix.basename(rel)}`;
      files.push({ path: target, source, sha256: await sha256File(source) });
      if (path.posix.basename(rel) !== 'flow-guard.mjs') continue;
      if (agents.includes('claude')) hooks.push(...flowGuardHooks(target));
      if (agents.includes('codex')) codexHooks.push(...codexGuardHooks(target));
    }
  }
  let agentsMdBody: string | null = null;
  const subagentTargets = SUBAGENT_TARGETS.filter((st) => agents.includes(st.id));
  for (const st of subagentTargets) {
    for (const { item, from } of codexItems(claudeItems)) {
      const target = `${st.skillsDir}/${path.posix.basename(item.target)}`;
      items.push({ source: item.source, target, kind: st.skillKind });
      files.push(...(await targetSkillFiles(st, contentRoot, item.source, target, from === 'flow' ? 'flow' : 'skill', flows)));
    }
    for (const i of claudeItems) {
      if (i.kind !== 'agent') continue;
      const target = `${st.agentsDir}/${baseName(i.target)}.md`;
      items.push({ source: i.source, target, kind: st.agentKind });
      files.push(textFile(target, st.agentText(baseName(i.target), await readFile(i.source, 'utf8'), posix(contentRoot, i.source))));
    }
  }
  if (agents.includes('codex') || subagentTargets.length > 0) {
    const ask = claudeItems.find((i) => i.kind === 'rule' && baseName(i.target) === AGENTS_MD_RULE);
    if (ask !== undefined) {
      const raw = (await readFile(ask.source, 'utf8')).replace(/\r\n/g, '\n');
      agentsMdBody = splitFrontmatter(raw)?.body.replace(/^\n+/, '') ?? raw; // frontmatter is for Claude Code only
    }
    if (flowTools && agents.includes('codex')) {
      const assistant = claudeItems.find((i) => i.kind === 'rule' && baseName(i.target) === ASSISTANT_RULE);
      const rule = async (i: InstallItem): Promise<string> => {
        const raw = (await readFile(i.source, 'utf8')).replace(/\r\n/g, '\n');
        return (splitFrontmatter(raw)?.body ?? raw).replace(/^\n+/, '').replace(/\n+$/, '\n');
      };
      agentsMdBody = [...(assistant === undefined ? [] : [await rule(assistant)]), ...(ask === undefined ? [] : [await rule(ask)]), CODEX_FLOW_NOTE].join('\n');
    }
  }
  if (agents.includes('codex')) {
    for (const { item, from } of codexItems(claudeItems)) {
      items.push(item);
      files.push(...(await codexSkillFiles(contentRoot, item, from, flows)));
    }
    if (flowTools) {
      // flow editions: the developer and the tester are custom agents (TOML), not step files
      for (const i of claudeItems) {
        if (i.kind !== 'agent') continue;
        const agent = baseName(i.target);
        const target = `${CODEX_AGENTS_DIR}/${agent}.toml`;
        items.push({ source: i.source, target, kind: 'codex-agent' });
        files.push(textFile(target, codexAgentToml(agent, await readFile(i.source, 'utf8'), posix(contentRoot, i.source))));
      }
    }
    items.push({ source: '', target: CODEX_RULES_PATH, kind: 'codex-file' });
    files.push(textFile(CODEX_RULES_PATH, codexRulesText(prefixes)));
  }
  // step skills: copied as is under .maestrokit/steps/ for every agent (never a skill in an agent's menu)
  const codexNotes = agents.includes('codex'); // the Codex-only notes of step skills stay only for Codex
  for (const skill of catalog.processSkills) {
    for (const rel of await filesUnder(skill.dir)) {
      const source = abs(skill.dir, rel);
      const target = `${STEPS_DIR}/${skill.name}/${rel}`;
      if (!codexNotes && rel.endsWith('.md')) {
        const raw = await readFile(source, 'utf8');
        const text = stripCodexNotes(raw);
        if (text !== raw) {
          files.push({ path: target, source, sha256: sha256Text(text), text });
          continue;
        }
      }
      files.push({ path: target, source, sha256: await sha256File(source) });
    }
  }
  if (agents.includes('codex')) {
    // Codex: the flow rules and the tester as step files, rewritten, without frontmatter
    for (const i of claudeItems) {
      const inAgentsMd = baseName(i.target) === AGENTS_MD_RULE || (flowTools && baseName(i.target) === ASSISTANT_RULE);
      if ((i.kind === 'rule' && !inAgentsMd) || (i.kind === 'agent' && !flowTools)) {
        const rel = `${STEPS_DIR}/${baseName(i.target)}.md`;
        files.push(textFile(rel, codexStepText(await readFile(i.source, 'utf8'), posix(contentRoot, i.source))));
      }
    }
  }
  for (const st of subagentTargets) {
    // the flow rules as a step file (the tester is a real subagent); pairs of these agents are refused
    for (const i of claudeItems) {
      if (i.kind === 'rule' && baseName(i.target) !== AGENTS_MD_RULE) {
        files.push(textFile(`${STEPS_DIR}/${baseName(i.target)}.md`, st.stepText(await readFile(i.source, 'utf8'), posix(contentRoot, i.source))));
      }
    }
  }
  const stepFiles = files.filter((f) => f.path.startsWith(`${STEPS_DIR}/`)).length;
  files.sort(byPath);

  return { project, items, files, stepFiles, commands: cmds, allow: allowRules(cmds, scripts, manager, name), prefixes, agents: [...agents], hooks, codexHooks, agentsMdBody };
}

/** Counts of the summary line per kind. */
export const countKind = (items: readonly InstallItem[], kind: InstallKind): number => items.filter((i) => i.kind === kind).length;

/** The lines of the exclude block for these items, anchored with the repo prefix. */
export function excludeEntries(
  project: Project,
  items: readonly InstallItem[],
  settingsPath: string | null,
  extra: readonly string[] = [],
): string[] | null {
  if (project.git === null) return null;
  const prefix = `/${escapeGitPattern(project.git.prefix)}`;
  return [
    `${prefix}${MAESTROKIT_DIR}/`,
    ...(settingsPath === null ? [] : [`${prefix}${escapeGitPattern(settingsPath)}`]),
    ...items.map((i) => `${prefix}${i.target}${isFolderKind(i.kind) ? '/' : ''}`),
    ...extra.map((p) => `${prefix}${escapeGitPattern(p)}`),
  ];
}
