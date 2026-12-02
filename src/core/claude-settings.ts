import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { DetectedStack } from './stack.js';

/** Personal Claude Code settings: never shared, hidden from git by init. */
export const SETTINGS_PATH = '.claude/settings.local.json';

const rule = (prefix: string): string => `Bash(${prefix}:*)`;

/** Command prefixes every project gets: the tool's scripts and read-only git. */
const ALWAYS_PREFIXES: readonly string[] = ['npx maestrokit', 'git status', 'git diff', 'git log', 'git show', 'git ls-files'];

/** Rules every project gets: the tool's scripts and read-only git. */
export const ALWAYS_ALLOW: readonly string[] = ALWAYS_PREFIXES.map(rule);

export type SettingsPlan =
  | { readonly kind: 'write'; readonly path: string; readonly before: string | null; readonly text: string; readonly added: string[] }
  | { readonly kind: 'skip'; readonly path: string; readonly warning: string }
  | { readonly kind: 'none'; readonly path: string };

/** Command prefixes the flows run without asking: always + the profile's `allow_commands` + the variant's, deduped in that order. */
export function allowPrefixes(stack: DetectedStack | null): string[] {
  const prefixes = stack === null ? [] : [...stack.profile.allow_commands, ...(stack.profile.variants[stack.variant]?.allow_commands ?? [])];
  return [...new Set([...ALWAYS_PREFIXES, ...prefixes])];
}

/** `Bash(<prefix>:*)` rules for Claude Code, from `allowPrefixes`. */
export function allowRules(stack: DetectedStack | null): string[] {
  return allowPrefixes(stack).map(rule);
}

const isMapping = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What init will write to the settings file; reads only. */
export async function planSettings(projectDir: string, rules: readonly string[]): Promise<SettingsPlan> {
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
    const text = `${JSON.stringify({ permissions: { allow: [...rules] } }, null, 2)}\n`;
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
  if (added.length === 0) return { kind: 'none', path: SETTINGS_PATH };
  const merged = { ...data, permissions: { ...permissions, allow: [...current, ...added] } };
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
  if (!isMapping(data) || !isMapping(data.permissions) || !Array.isArray(data.permissions.allow)) return { kind: 'none' };
  const allow: readonly unknown[] = data.permissions.allow;
  const kept = allow.filter((r) => !(typeof r === 'string' && settings.added.includes(r)));
  const permissions = { ...data.permissions, allow: kept };
  const next = { ...data, permissions };
  const onlyEmpty = Object.keys(next).length === 1 && Object.keys(permissions).length === 1 && kept.length === 0;
  if (settings.created && onlyEmpty) return { kind: 'delete' };
  return { kind: 'write', text: `${JSON.stringify(next, null, 2)}\n` };
}
