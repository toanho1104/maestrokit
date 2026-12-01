import { runStale } from '../core/knowledge.js';
import type { Io } from '../lib/output.js';

/** `maestrokit stale [--knowledge <dir>] [--json]`: always exit 0 (BR5, BR6). */
export async function staleCommand(o: { cwd: string; io: Io; knowledge?: string; json: boolean }): Promise<number> {
  const report = await runStale({ cwd: o.cwd, ...(o.knowledge === undefined ? {} : { knowledgeDir: o.knowledge }) });
  if (o.json) {
    const { found: _found, ...data } = report;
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
