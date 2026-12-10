import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** Codex project hooks: never merged into a user's file beyond our own entries. */
export const CODEX_HOOKS_PATH = '.codex/hooks.json';

/** One hook of ours in `.codex/hooks.json`: event and the command for POSIX and Windows. */
export interface CodexHookSpec {
  readonly event: 'Stop' | 'UserPromptSubmit';
  readonly command: string;
  readonly commandWindows: string;
}

/** The guard script's Codex entries (stop guard, mid-run reminder); Codex has no agent identity in PreToolUse, so no edit guard. */
export function codexGuardHooks(script: string): CodexHookSpec[] {
  const run = (mode: string): Pick<CodexHookSpec, 'command' | 'commandWindows'> => ({
    command: `node "$(git rev-parse --show-toplevel)/${script}" ${mode}`,
    commandWindows: `node ${script} ${mode}`,
  });
  return [
    { event: 'Stop', ...run('stop') },
    { event: 'UserPromptSubmit', ...run('prompt') },
  ];
}

/** Ours only in the exact shape `codexGuardHooks` writes. */
const OURS = /^node "\$\(git rev-parse --show-toplevel\)\/\.maestrokit\/hooks\/[^/"]+\.mjs" \S+$/;
const isOurs = (command: unknown): boolean => typeof command === 'string' && OURS.test(command);

const isMapping = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const entryHooks = (e: unknown): unknown[] => (isMapping(e) && Array.isArray(e.hooks) ? (e.hooks as unknown[]) : []);

/** Entries without our hook commands; an entry left with no hooks is dropped, the user's other fields and hooks stay. */
function stripOurs(entries: readonly unknown[]): unknown[] {
  return entries.flatMap((e) => {
    if (!isMapping(e) || !Array.isArray(e.hooks)) return [e];
    const kept = (e.hooks as unknown[]).filter((h) => !(isMapping(h) && isOurs(h.command)));
    if (kept.length === (e.hooks as unknown[]).length) return [e];
    return kept.length === 0 ? [] : [{ ...e, hooks: kept }];
  });
}

/** `hooks` with our entries for `specs` in place: kept when already exact, else ours dropped and appended; the user's entries untouched. */
function mergeHooks(current: unknown, specs: readonly CodexHookSpec[]): Record<string, unknown> {
  const hooks: Record<string, unknown> = isMapping(current) ? { ...current } : {};
  for (const spec of specs) {
    const existing: unknown[] = Array.isArray(hooks[spec.event]) ? (hooks[spec.event] as unknown[]) : [];
    const ours = existing.flatMap(entryHooks).filter((h) => isMapping(h) && isOurs(h.command));
    const exact = ours.length === 1 && ours.some((h) => isMapping(h) && h.command === spec.command && h.commandWindows === spec.commandWindows);
    if (exact) continue;
    hooks[spec.event] = [...stripOurs(existing), { hooks: [{ type: 'command', command: spec.command, commandWindows: spec.commandWindows }] }];
  }
  return hooks;
}

export type CodexHooksPlan =
  | { readonly kind: 'write'; readonly path: string; readonly before: string | null; readonly text: string }
  | { readonly kind: 'skip'; readonly path: string; readonly warning: string }
  | { readonly kind: 'none'; readonly path: string };

const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`;

/** What init / update will write to `.codex/hooks.json`; reads only. An invalid file is left alone with a warning. */
export async function planCodexHooks(projectDir: string, specs: readonly CodexHookSpec[]): Promise<CodexHooksPlan> {
  const file = path.join(projectDir, ...CODEX_HOOKS_PATH.split('/'));
  let before: string | null = null;
  try {
    before = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return { kind: 'skip', path: CODEX_HOOKS_PATH, warning: `${CODEX_HOOKS_PATH} is not valid — no hooks added` };
  }
  if (before === null) return { kind: 'write', path: CODEX_HOOKS_PATH, before: null, text: json({ hooks: mergeHooks(undefined, specs) }) };
  let data: unknown;
  try {
    data = JSON.parse(before.replace(/^\uFEFF/, ''));
  } catch {
    return { kind: 'skip', path: CODEX_HOOKS_PATH, warning: `${CODEX_HOOKS_PATH} is not valid — no hooks added` };
  }
  if (!isMapping(data) || (data.hooks !== undefined && !isMapping(data.hooks))) {
    return { kind: 'skip', path: CODEX_HOOKS_PATH, warning: `${CODEX_HOOKS_PATH} is not valid — no hooks added` };
  }
  const merged = mergeHooks(data.hooks, specs);
  if (JSON.stringify(merged) === JSON.stringify(data.hooks ?? {})) return { kind: 'none', path: CODEX_HOOKS_PATH };
  return { kind: 'write', path: CODEX_HOOKS_PATH, before, text: json({ ...data, hooks: merged }) };
}

export type CodexHooksRemoval = { readonly kind: 'none' } | { readonly kind: 'write'; readonly text: string } | { readonly kind: 'delete' };

/** How uninstall takes back our hooks: only our entries go; a file init created that is left empty is deleted. */
export async function planCodexHooksRemoval(
  projectDir: string,
  recorded: { readonly path: string; readonly created: boolean } | null | undefined,
): Promise<CodexHooksRemoval> {
  if (recorded == null) return { kind: 'none' };
  let data: unknown;
  try {
    data = JSON.parse((await readFile(path.join(projectDir, ...recorded.path.split('/')), 'utf8')).replace(/^\uFEFF/, ''));
  } catch {
    return { kind: 'none' };
  }
  if (!isMapping(data) || !isMapping(data.hooks)) return { kind: 'none' };
  let changed = false;
  const hooks: Record<string, unknown> = {};
  for (const [event, entries] of Object.entries(data.hooks)) {
    if (!Array.isArray(entries)) {
      hooks[event] = entries;
      continue;
    }
    const kept = stripOurs(entries as unknown[]);
    if (JSON.stringify(kept) !== JSON.stringify(entries)) changed = true;
    if (kept.length > 0 || kept.length === entries.length) hooks[event] = kept;
  }
  if (!changed) return { kind: 'none' };
  const next: Record<string, unknown> = { ...data };
  if (Object.keys(hooks).length === 0) delete next.hooks;
  else next.hooks = hooks;
  if (recorded.created && Object.keys(next).length === 0) return { kind: 'delete' };
  return { kind: 'write', text: json(next) };
}
