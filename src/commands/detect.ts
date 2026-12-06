import { loadCatalog } from '../core/catalog.js';
import { detectProject, type ProjectFacts } from '../core/detect.js';
import { MaestroError } from '../core/errors.js';
import { readInstallRecord } from '../core/install-record.js';
import { stackSkillRules, suggestSkills, type Suggestion } from '../core/skill-detect.js';
import type { Io } from '../lib/output.js';

const DEPS_SHOWN = 10;
const SKILL_DIR = /^\.(?:claude|agents|cursor)\/skills\/([^/]+)\//;

/** Names of the skills an install holds (none when maestrokit is not installed). */
export async function installedSkills(dir: string): Promise<Set<string>> {
  try {
    const record = await readInstallRecord(dir);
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

/** Facts of the project and the stack skills to suggest for it. */
export async function detectWithSuggestions(dir: string, contentRoot: string): Promise<{ facts: ProjectFacts; suggestions: Suggestion[] }> {
  const facts = await detectProject(dir);
  const rules = await stackSkillRules(await loadCatalog(contentRoot));
  return { facts, suggestions: suggestSkills(rules, facts, await installedSkills(dir)) };
}

const pct = (n: number): string => `${String(Math.round(n))} %`;

/** `maestrokit detect [--json]`: languages, manifests and suggested stack skills (0 AI tokens). */
export async function detectCommand(o: { cwd: string; io: Io; json: boolean; contentRoot: string }): Promise<number> {
  const { facts, suggestions } = await detectWithSuggestions(o.cwd, o.contentRoot);
  if (o.json) {
    o.io.stdout.write(`${JSON.stringify({ languages: facts.languages, manifests: facts.manifests, suggestions })}\n`);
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
    lines.push(`Install them: npx maestrokit skills add --suggested   (or: npx maestrokit skills add ${suggestions[0]?.skill ?? '<name>'} …)`);
  }
  o.io.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}
