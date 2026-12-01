import { checkStructure } from '../core/structure.js';
import type { Io } from '../lib/output.js';

/** `maestrokit check-structure [files…] [--knowledge <dir>] [--json]` (BR6); always exit 0. */
export async function checkStructureCommand(o: { cwd: string; io: Io; files: string[]; knowledge?: string; json: boolean }): Promise<number> {
  const r = await checkStructure({
    cwd: o.cwd,
    ...(o.knowledge === undefined ? {} : { knowledgeDir: o.knowledge }),
    ...(o.files.length === 0 ? {} : { files: o.files }),
  });
  if (o.json) {
    o.io.stdout.write(`${JSON.stringify(r)}\n`);
    return 0;
  }
  if (!r.found) {
    o.io.stdout.write('no structure.md yet\n');
    return 0;
  }
  if (r.misses.length === 0) {
    o.io.stdout.write(`structure ok (${String(r.checked.length)} new files checked)\n`);
    return 0;
  }
  o.io.stdout.write(`${r.misses.map((f) => `✖ ${f} — no structure row fits`).join('\n')}\n`);
  return 0;
}
