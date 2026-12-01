import { buildMap, mapPath } from '../core/code-map.js';
import { symbols, type Io } from '../lib/output.js';

/** `maestrokit map [--knowledge <dir>] [--json]`: refresh the code map (BR4). */
export async function mapCommand(o: { cwd: string; io: Io; knowledge?: string; json: boolean }): Promise<number> {
  const r = await buildMap({ cwd: o.cwd, ...(o.knowledge === undefined ? {} : { knowledgeDir: o.knowledge }) });
  for (const w of r.warnings) o.io.stderr.write(`${symbols.warning} ${w}\n`);
  if (o.json) {
    o.io.stdout.write(`${JSON.stringify({ files: r.map.files.length, reRead: r.reRead, reader: r.map.reader })}\n`);
  } else {
    o.io.stdout.write(`map: ${String(r.map.files.length)} files, ${String(r.reRead)} re-read (${r.map.reader} reader) → ${mapPath(o.cwd, o.knowledge)}\n`);
  }
  return 0;
}
