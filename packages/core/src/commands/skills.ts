import { loadCatalog } from '../catalog.js';
import { MaestroError } from '../errors.js';
import { readInstallRecord } from '../install-record.js';
import type { PackageInfo } from '../package.js';
import { symbols, type Io } from '../lib/output.js';
import { detectWithSuggestions, installedSkills, uncoveredNotice } from './detect.js';
import { runUpdate } from './update.js';

export interface SkillsAddOptions {
  readonly cwd: string;
  readonly io: Io;
  readonly signal: AbortSignal;
  readonly pkg: PackageInfo;
  readonly names: readonly string[];
  /** Add every current suggestion of `detect` instead of `names`. */
  readonly suggested: boolean;
  /** Content tree to install from; default = the package root. */
  readonly contentRoot?: string;
}

/** `<name> skills add <name...> | --suggested`: installs stack skills into an existing install (BR6–BR8). */
export async function runSkillsAdd(o: SkillsAddOptions): Promise<number> {
  const name = o.pkg.edition.name;
  if ((o.names.length === 0) === !o.suggested) {
    o.io.stderr.write(`${symbols.error} give skill names or --suggested (not both)\n  Example: ${name} skills add rn-core\n`);
    return 2;
  }
  const contentRoot = o.contentRoot ?? o.pkg.root;
  const record = await readInstallRecord(o.cwd, name);
  if (record.packageVersion !== o.pkg.version) {
    throw new MaestroError('NOT_INSTALLED', `This project has ${name} ${record.packageVersion}, this is ${o.pkg.version}`, {
      hint: `Run ${name} update first, then add the skills.`,
    });
  }

  let names: string[];
  if (o.suggested) {
    const found = await detectWithSuggestions(o.cwd, contentRoot, name);
    names = found.suggestions.map((s) => s.skill);
    const notice = uncoveredNotice(found.uncovered, o.pkg.edition);
    if (names.length === 0) {
      o.io.stdout.write('No stack skills to suggest for this project — nothing added.\n');
      if (notice !== null) o.io.stdout.write(`${notice}\n`);
      return 0;
    }
    if (notice !== null) o.io.stdout.write(`${notice}\n`);
  } else {
    const known = (await loadCatalog(contentRoot)).stackSkills.map((s) => s.name).sort();
    const unknown = o.names.filter((n) => !known.includes(n));
    if (unknown.length > 0) {
      throw new MaestroError('UNKNOWN_SKILL', `Unknown stack skill: ${unknown.join(', ')} — nothing added`, { hint: `Known stack skills: ${known.join(', ')}` });
    }
    names = [...new Set(o.names)];
  }

  const installed = await installedSkills(o.cwd, name);
  const already = names.filter((n) => installed.has(n));
  const toAdd = names.filter((n) => !installed.has(n)).sort();
  for (const n of already) o.io.stdout.write(`${n}: already installed\n`);
  if (toAdd.length === 0) return 0;

  await runUpdate({ cwd: o.cwd, io: o.io, signal: o.signal, pkg: o.pkg, force: false, addSkills: toAdd, silent: true, ...(o.contentRoot === undefined ? {} : { contentRoot: o.contentRoot }) });
  o.io.stdout.write(`${symbols.success} ${String(toAdd.length)} skill${toAdd.length === 1 ? '' : 's'} added: ${toAdd.join(', ')}\n`);
  return 0;
}
