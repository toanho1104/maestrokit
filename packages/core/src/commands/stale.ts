import type { PackageInfo } from '../package.js';
import { runStale } from '../knowledge.js';
import { symbols, type Io } from '../lib/output.js';

/** `<name> stale [modules...] [--knowledge <dir>] [--json]`: exit 0; an unknown module name → exit 2 (usage). */
export async function staleCommand(o: { cwd: string; io: Io; pkg: PackageInfo; knowledge?: string; json: boolean; modules?: readonly string[] }): Promise<number> {
  const report = await runStale({
    cwd: o.cwd,
    name: o.pkg.edition.name,
    ...(o.knowledge === undefined ? {} : { knowledgeDir: o.knowledge }),
    ...(o.modules === undefined ? {} : { modules: o.modules }),
  });
  if (report.unknown.length > 0) {
    const known = report.known.join(', ');
    const names = report.unknown.map((m) => `"${m}"`).join(', ');
    o.io.stderr.write(`${symbols.error} unknown module ${names} — known: ${known === '' ? 'none' : known}\n`);
    return 2;
  }
  if (o.json) {
    const { found: _found, known: _known, ...data } = report;
    o.io.stdout.write(`${JSON.stringify(data)}\n`);
    return 0;
  }
  if (!report.found) {
    o.io.stdout.write('no knowledge tree yet\n');
    return 0;
  }
  if (report.fresh) {
    o.io.stdout.write(`knowledge is up to date (${String(report.notes)} notes)\n`);
    return 0;
  }
  const lines: string[] = [];
  for (const m of report.modules) {
    const parts = [
      ...m.changed.map((f) => `CHANGED ${f}`),
      ...m.missing.map((f) => `MISSING ${f}`),
      ...m.new.map((f) => `NEW ${f}`),
      ...m.depChanged.map((f) => `DEP-CHANGED ${f}`),
    ];
    if (parts.length > 0) lines.push(`${m.module}: ${parts.join(' · ')}`);
  }
  o.io.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}
