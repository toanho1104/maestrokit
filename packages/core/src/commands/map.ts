import { buildMap, codeMapDir, mapPath, topImported } from '../code-map.js';
import type { PackageInfo } from '../package.js';
import { symbols, type Io } from '../lib/output.js';

const TOP_EXPORTS_SHOWN = 5;

/** `<name> map [--top <n>] [--knowledge <dir>] [--json]`: refresh the code map; `--top` lists the most-imported files. */
export async function mapCommand(o: { cwd: string; io: Io; pkg: PackageInfo; knowledge?: string; json: boolean; top?: string }): Promise<number> {
  let top: number | undefined;
  if (o.top !== undefined) {
    top = /^\d+$/.test(o.top) ? Number(o.top) : 0;
    if (!Number.isSafeInteger(top) || top < 1) {
      o.io.stderr.write(`${symbols.error} --top must be a positive integer\n`);
      return 2;
    }
  }
  const r = await buildMap({ cwd: o.cwd, name: o.pkg.edition.name, ...(o.knowledge === undefined ? {} : { knowledgeDir: o.knowledge }) });
  for (const w of r.warnings) o.io.stderr.write(`${symbols.warning} ${w}\n`);
  const most = top === undefined ? undefined : topImported(r.map, top);
  if (o.json) {
    const data = { files: r.map.files.length, reRead: r.reRead, reader: r.map.reader, mdWritten: r.mdWritten, mdDeleted: r.mdDeleted, ...(most === undefined ? {} : { top: most }) };
    o.io.stdout.write(`${JSON.stringify(data)}\n`);
    return 0;
  }
  o.io.stdout.write(`map: ${String(r.map.files.length)} files, ${String(r.reRead)} re-read (${r.map.reader} reader) → ${mapPath(o.cwd, o.knowledge)}\n`);
  o.io.stdout.write(`code map: ${String(r.mdWritten)} md written, ${String(r.mdDeleted)} deleted → ${codeMapDir(o.cwd, o.knowledge)}\n`);
  if (most !== undefined) {
    o.io.stdout.write('Most imported:\n');
    for (const t of most) {
      const shown = t.exports.slice(0, TOP_EXPORTS_SHOWN).join(', ') + (t.exports.length > TOP_EXPORTS_SHOWN ? ', …' : '');
      o.io.stdout.write(`  ${String(t.importers)} ${t.file}${t.exports.length === 0 ? '' : ` — ${shown}`}\n`);
    }
  }
  return 0;
}
