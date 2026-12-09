import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { CommandName, Commands } from './schemas/config.js';

/** Personal Claude Code settings: never shared, hidden from git by init. */
export const SETTINGS_PATH = '.claude/settings.local.json';

const rule = (prefix: string): string => `Bash(${prefix}:*)`;

/** Command prefixes every project gets: the tool's scripts, read-only git and the read-only commands the step skills name. */
const alwaysPrefixes = (name: string): readonly string[] => [`npx ${name}`, 'git status', 'git diff', 'git log', 'git show', 'git ls-files', 'git hash-object', 'git rev-parse', 'tail', 'grep'];

/** Rules every project gets: `Bash(<prefix>:*)` for each always-allowed prefix of the edition `name`. */
export const alwaysAllow = (name: string): readonly string[] => alwaysPrefixes(name).map(rule);

/** One hook entry of ours in the settings file: event, optional tool matcher, command. */
export interface HookSpec {
  readonly event: 'PreToolUse' | 'Stop' | 'UserPromptSubmit';
  readonly matcher?: string;
  readonly command: string;
}

/** Where installed hook scripts live; our hook commands run a script in this folder (see `isOurs`). */
export const HOOKS_DIR = '.maestrokit/hooks';

/** The guard script's entries: edit guard, stop guard, mid-run reminder. Commands run `node` on the script; the project-dir placeholder is the one the Claude Code hooks docs give (quoted for shell form). */
export function flowGuardHooks(script: string): HookSpec[] {
  const run = (mode: string): string => `node "\${CLAUDE_PROJECT_DIR}/${script}" ${mode}`;
  return [
    { event: 'PreToolUse', matcher: 'Edit|Write|MultiEdit|NotebookEdit', command: run('edit') },
    { event: 'Stop', command: run('stop') },
    { event: 'UserPromptSubmit', command: run('prompt') },
  ];
}

/** Ours only in the exact shape `flowGuardHooks` writes: `node "${CLAUDE_PROJECT_DIR}/.maestrokit/hooks/<name>.mjs" <mode>`. */
const OURS = /^node "\$\{CLAUDE_PROJECT_DIR\}\/\.maestrokit\/hooks\/[^/"]+\.mjs" \S+$/;
const isOurs = (command: unknown): boolean => typeof command === 'string' && OURS.test(command);

type HookEntry = Record<string, unknown>;
const entryHooks = (e: unknown): unknown[] => (isMapping(e) && Array.isArray(e.hooks) ? (e.hooks as unknown[]) : []);

/** `hooks` with our entries for `specs` in place: kept when already exact, else ours dropped and appended; the user's entries untouched. */
function mergeHooks(current: unknown, specs: readonly HookSpec[]): Record<string, unknown> {
  const hooks: Record<string, unknown> = isMapping(current) ? { ...current } : {};
  for (const spec of specs) {
    const existing: unknown[] = Array.isArray(hooks[spec.event]) ? (hooks[spec.event] as unknown[]) : [];
    const ours = existing.flatMap(entryHooks).filter((h) => isMapping(h) && isOurs(h.command));
    const exact = existing.some((e) => isMapping(e) && e.matcher === spec.matcher && entryHooks(e).some((h) => isMapping(h) && h.command === spec.command));
    if (exact && ours.length === 1) continue;
    const stripped = stripOurs(existing);
    const entry: HookEntry = { ...(spec.matcher === undefined ? {} : { matcher: spec.matcher }), hooks: [{ type: 'command', command: spec.command }] };
    hooks[spec.event] = [...stripped, entry];
  }
  return hooks;
}

/** Entries without our hook commands; an entry left with no hooks is dropped, the user's other fields and hooks stay. */
function stripOurs(entries: readonly unknown[]): unknown[] {
  return entries.flatMap((e) => {
    if (!isMapping(e) || !Array.isArray(e.hooks)) return [e];
    const kept = (e.hooks as unknown[]).filter((h) => !(isMapping(h) && isOurs(h.command)));
    if (kept.length === (e.hooks as unknown[]).length) return [e];
    return kept.length === 0 ? [] : [{ ...e, hooks: kept }];
  });
}

export type SettingsPlan =
  | { readonly kind: 'write'; readonly path: string; readonly before: string | null; readonly text: string; readonly added: string[] }
  | { readonly kind: 'skip'; readonly path: string; readonly warning: string }
  | { readonly kind: 'none'; readonly path: string };

/** config.yml commands that give an allow rule; install and install_dev never do. */
const ALLOWED_COMMANDS: readonly CommandName[] = ['typecheck', 'lint', 'test', 'test_related', 'format'];
/** package.json scripts that give `<manager> run <name>`. */
const ALLOWED_SCRIPTS: readonly string[] = ['typecheck', 'lint', 'test'];
const UNSAFE_WORD = /^(install|add|get|build|publish|submit|upload|deploy|rm|push|commit|reset)$/i;
const MAX_WORDS = 3;

/**
 * First words of a command up to its first argument (`-x`, `./path`, `/path`, `{files}`, `a=b`), at most 3;
 * null for a compound or unsafe command, and for one word alone (`pnpm -r test` would allow all of `pnpm`).
 */
export function prefixOf(command: string): string | null {
  if (/[;&|`$<>()]/.test(command)) return null;
  const words: string[] = [];
  for (const word of command.trim().split(/\s+/)) {
    if (word === '' || /^[-./{]/.test(word) || word.includes('=') || words.length === MAX_WORDS) break;
    words.push(word);
  }
  if (words.length < 2 || words.some((w) => UNSAFE_WORD.test(w))) return null;
  return words.join(' ');
}

/**
 * Command prefixes the flows run without asking: always, then the config.yml commands (not install),
 * then `<manager> run <name>` for the package.json typecheck/lint/test scripts (+ `npm test` with npm); deduped in that order.
 */
export function allowPrefixes(commands: Commands, scripts: readonly string[], manager: string, name: string): string[] {
  const out: string[] = [...alwaysPrefixes(name)];
  for (const name of ALLOWED_COMMANDS) {
    const command = commands[name];
    const prefix = typeof command === 'string' ? prefixOf(command) : null;
    if (prefix !== null) out.push(prefix);
  }
  for (const name of ALLOWED_SCRIPTS) {
    if (!scripts.includes(name)) continue;
    out.push(`${manager} run ${name}`);
    if (name === 'test' && manager === 'npm') out.push('npm test');
  }
  return [...new Set(out)];
}

/** `Bash(<prefix>:*)` rules for Claude Code, from `allowPrefixes`. */
export function allowRules(commands: Commands, scripts: readonly string[], manager: string, name: string): string[] {
  return allowPrefixes(commands, scripts, manager, name).map(rule);
}

const isMapping = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What init will write to the settings file; reads only. */
export async function planSettings(projectDir: string, rules: readonly string[], hooks: readonly HookSpec[] = []): Promise<SettingsPlan> {
  const abs = path.join(projectDir, ...SETTINGS_PATH.split('/'));
  let before: string | null = null;
  try {
    before = await readFile(abs, 'utf8');
  } catch (error) {
    // a folder or an unreadable file is left alone like an invalid one (step 5 F5)
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return { kind: 'skip', path: SETTINGS_PATH, warning: `${SETTINGS_PATH} is not valid — no command rules added` };
    }
  }
  if (before === null) {
    const fresh = { permissions: { allow: [...rules] }, ...(hooks.length === 0 ? {} : { hooks: mergeHooks(undefined, hooks) }) };
    const text = `${JSON.stringify(fresh, null, 2)}\n`;
    return { kind: 'write', path: SETTINGS_PATH, before: null, text, added: [...rules] };
  }
  const warning = `${SETTINGS_PATH} is not valid — no command rules added`;
  let data: unknown;
  try {
    data = JSON.parse(before.replace(/^\uFEFF/, ''));
  } catch {
    return { kind: 'skip', path: SETTINGS_PATH, warning };
  }
  if (!isMapping(data)) return { kind: 'skip', path: SETTINGS_PATH, warning };
  const permissions = data.permissions ?? {};
  if (!isMapping(permissions)) return { kind: 'skip', path: SETTINGS_PATH, warning };
  const allow: unknown = permissions.allow ?? [];
  if (!Array.isArray(allow)) return { kind: 'skip', path: SETTINGS_PATH, warning };
  const current: readonly unknown[] = allow;
  const added = rules.filter((r) => !current.includes(r));
  const mergedHooks = hooks.length === 0 ? undefined : mergeHooks(data.hooks, hooks);
  const hooksChanged = mergedHooks !== undefined && JSON.stringify(mergedHooks) !== JSON.stringify(data.hooks ?? {});
  if (added.length === 0 && !hooksChanged) return { kind: 'none', path: SETTINGS_PATH };
  const merged = { ...data, permissions: { ...permissions, allow: [...current, ...added] }, ...(mergedHooks === undefined ? {} : { hooks: mergedHooks }) };
  return { kind: 'write', path: SETTINGS_PATH, before, text: `${JSON.stringify(merged, null, 2)}\n`, added };
}

export type SettingsRemoval = { readonly kind: 'none' } | { readonly kind: 'write'; readonly text: string } | { readonly kind: 'delete' };

/**
 * How uninstall takes back the rules init added: the tool's rules leave `permissions.allow`,
 * everything else stays; a file init created that is left with nothing else is deleted. Missing or invalid file → none.
 */
export async function planSettingsRemoval(
  projectDir: string,
  settings: { readonly path: string; readonly created: boolean; readonly added: readonly string[] } | null | undefined,
): Promise<SettingsRemoval> {
  if (settings == null) return { kind: 'none' };
  let text: string;
  try {
    text = await readFile(path.join(projectDir, ...settings.path.split('/')), 'utf8');
  } catch {
    return { kind: 'none' };
  }
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { kind: 'none' };
  }
  if (!isMapping(data)) return { kind: 'none' };
  const hooksLeft = removeOurHooks(data.hooks);
  const hasAllow = isMapping(data.permissions) && Array.isArray(data.permissions.allow);
  if (!hasAllow && !hooksLeft.changed) return { kind: 'none' };
  let next: Record<string, unknown> = { ...data };
  if (hooksLeft.changed) {
    if (hooksLeft.hooks === undefined) delete next.hooks;
    else next.hooks = hooksLeft.hooks;
  }
  let kept: readonly unknown[] = [];
  let permissionKeys = 0;
  if (isMapping(data.permissions) && Array.isArray(data.permissions.allow)) {
    const allow: readonly unknown[] = data.permissions.allow;
    kept = allow.filter((r) => !(typeof r === 'string' && settings.added.includes(r)));
    const permissions = { ...data.permissions, allow: kept };
    permissionKeys = Object.keys(permissions).length;
    next = { ...next, permissions };
  }
  const onlyEmpty = Object.keys(next).length === 1 && permissionKeys === 1 && kept.length === 0;
  if (settings.created && onlyEmpty) return { kind: 'delete' };
  return { kind: 'write', text: `${JSON.stringify(next, null, 2)}\n` };
}

/** `hooks` without our entries; undefined when nothing is left (the key goes), `changed` false when none were ours. */
function removeOurHooks(current: unknown): { readonly changed: boolean; readonly hooks: Record<string, unknown> | undefined } {
  if (!isMapping(current)) return { changed: false, hooks: undefined };
  let changed = false;
  const hooks: Record<string, unknown> = {};
  for (const [event, entries] of Object.entries(current)) {
    if (!Array.isArray(entries)) {
      hooks[event] = entries;
      continue;
    }
    const kept = stripOurs(entries as unknown[]);
    if (JSON.stringify(kept) !== JSON.stringify(entries)) changed = true;
    if (kept.length > 0 || kept.length === entries.length) hooks[event] = kept;
  }
  return { changed, hooks: Object.keys(hooks).length === 0 ? undefined : hooks };
}
