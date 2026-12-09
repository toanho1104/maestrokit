import { loadCatalog } from '../catalog.js';
import { detectProject, type ProjectFacts } from '../detect.js';
import type { AgentId } from '../agents.js';
import type { Edition } from '../edition.js';
import { MaestroError } from '../errors.js';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { PackageInfo } from '../package.js';
import { readInstallRecord } from '../install-record.js';
import { stackSkillRules, suggestSkills, uncoveredLanguages, type Suggestion, type UncoveredLanguage } from '../skill-detect.js';
import type { Io } from '../lib/output.js';

const DEPS_SHOWN = 10;
const SKILL_DIR = /^\.(?:claude|agents|cursor)\/skills\/([^/]+)\//;

/** Names of the skills an install holds (none when the toolkit is not installed). */
export async function installedSkills(dir: string, name: string): Promise<Set<string>> {
  try {
    const record = await readInstallRecord(dir, name);
    const names = new Set(record.skills ?? []);
    for (const f of record.files) {
      const m = SKILL_DIR.exec(f.path);
      if (m?.[1] !== undefined) names.add(m[1]);
    }
    return names;
  } catch (error) {
    if (error instanceof MaestroError && error.code === 'NOT_INSTALLED') return new Set();
    throw error;
  }
}

/** Folder names under the agents' skills folders (own skills the install record does not know). */
async function skillFolders(dir: string): Promise<Set<string>> {
  const names = new Set<string>();
  for (const root of ['.claude', '.agents', '.cursor']) {
    try {
      for (const e of await readdir(path.join(dir, root, 'skills'), { withFileTypes: true })) if (e.isDirectory()) names.add(e.name);
    } catch {
      // no skills folder there
    }
  }
  return names;
}

/** Facts of the project, the stack skills to suggest for it and the languages no skill covers. */
export async function detectWithSuggestions(
  dir: string,
  contentRoot: string,
  name: string,
): Promise<{ facts: ProjectFacts; suggestions: Suggestion[]; uncovered: UncoveredLanguage[] }> {
  const facts = await detectProject(dir, name);
  const rules = await stackSkillRules(await loadCatalog(contentRoot));
  const installed = await installedSkills(dir, name);
  const present = new Set([...installed, ...(await skillFolders(dir))]);
  return { facts, suggestions: suggestSkills(rules, facts, installed), uncovered: uncoveredLanguages(rules, facts, present) };
}

/** The notice for languages with no shipped skill — the first line plus the three options — or null when there are none. */
export function uncoveredNotice(uncovered: readonly UncoveredLanguage[], edition: Edition, agents: readonly AgentId[] = edition.agents): string | null {
  if (uncovered.length === 0) return null;
  const langs = uncovered.map((u) => `${u.language} (${String(u.share)} %)`).join(', ');
  const own = uncovered.map((u) => u.language.toLowerCase());
  const pair = own.map((l) => `${l}-core / ${l}-testing`).join(', ');
  const writes = own.map((l) => `${l}-core and ${l}-testing`).join(', ');
  const prefix = agents.length > 0 && agents.every((a) => a === 'codex') ? '$' : '/';
  const who = edition.learnCommand === null ? 'the assistant, at your first request' : `${prefix}${edition.learnCommand}-shallow`;
  return [
    `No ${edition.name} skill for ${langs} yet — the flows still work; your own ${pair} skill fits them (README: "Your own skills and other stacks").`,
    '  1. skip (not recommended)',
    `  2. recommended: ${who} writes ${writes} from the official docs and your code`,
    '  3. add an outside skill to your agent\'s skills folder (README: "Your own skills and other stacks")',
  ].join('\n');
}

const pct = (n: number): string => `${String(Math.round(n))} %`;

/** `<name> detect [--json]`: languages, manifests and suggested stack skills (0 AI tokens). */
export async function detectCommand(o: { cwd: string; io: Io; pkg: PackageInfo; json: boolean; contentRoot: string }): Promise<number> {
  const name = o.pkg.edition.name;
  const { facts, suggestions, uncovered } = await detectWithSuggestions(o.cwd, o.contentRoot, name);
  if (o.json) {
    o.io.stdout.write(`${JSON.stringify({ languages: facts.languages, manifests: facts.manifests, suggestions, uncovered })}\n`);
    return 0;
  }
  const lines: string[] = ['Languages:'];
  if (facts.languages.length === 0) lines.push('  none found');
  const width = Math.max(0, ...facts.languages.map((l) => l.name.length));
  for (const l of facts.languages) lines.push(`  ${l.name.padEnd(width)}  ${pct(l.share).padStart(5)}  ${l.folders.join(', ')}`);
  lines.push('Manifests:');
  if (facts.manifests.length === 0) lines.push('  none found');
  for (const m of facts.manifests) {
    const shown = m.dependencies.slice(0, DEPS_SHOWN).join(', ');
    const more = m.dependencies.length > DEPS_SHOWN ? `, +${String(m.dependencies.length - DEPS_SHOWN)} more` : '';
    lines.push(`  ${m.path}${shown === '' ? '' : ` — ${shown}${more}`}`);
  }
  if (suggestions.length === 0) {
    lines.push('No stack skills to suggest for this project.');
  } else {
    lines.push('Suggested skills:');
    for (const s of suggestions) lines.push(`  ${s.skill} — ${s.reason}`);
    lines.push(`Install them: npx ${name} skills add --suggested   (or: npx ${name} skills add ${suggestions[0]?.skill ?? '<name>'} …)`);
  }
  const notice = uncoveredNotice(uncovered, o.pkg.edition);
  if (notice !== null) lines.push(notice);
  o.io.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}
