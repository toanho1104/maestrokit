import type { PackageInfo } from '../package.js';
import { buildMap, findName } from '../code-map.js';
import { symbols, type Io } from '../lib/output.js';

/** `<name> where <name> [--knowledge <dir>] [--json]`; always exit 0. */
export async function whereCommand(o: { cwd: string; io: Io; pkg: PackageInfo; name: string; knowledge?: string; json: boolean }): Promise<number> {
  const { map, warnings } = await buildMap({ cwd: o.cwd, name: o.pkg.edition.name, ...(o.knowledge === undefined ? {} : { knowledgeDir: o.knowledge }) });
  for (const w of warnings) o.io.stderr.write(`${symbols.warning} ${w}\n`);
  const r = findName(map, o.name);
  if (o.json) {
    o.io.stdout.write(`${JSON.stringify({ name: o.name, ...r })}\n`);
    return 0;
  }
  if (r.definitions.length === 0) {
    o.io.stdout.write(`no export named ${o.name}\n`);
    return 0;
  }
  const lines = [
    ...r.definitions.map((d) => `defined: ${d.file} (${d.kind})`),
    ...(r.importers.length === 0 ? ['imported by: none'] : r.importers.map((f) => `imported by: ${f}`)),
  ];
  o.io.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}
