import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildLookup, parseKeywords, type LookupFile, type LookupSource } from '../flow-tools/lookup.js';
import { symbols, type Io } from '../lib/output.js';

const ROOT = '.maestrokit';

async function readOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function mdIn(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((f) => f.endsWith('.md')).sort();
  } catch {
    return [];
  }
}

async function collect(cwd: string): Promise<LookupFile[]> {
  const wanted: [LookupSource, string][] = [
    ['notes', `${ROOT}/notes/index.md`],
    ...(await mdIn(path.join(cwd, ROOT, 'notes', 'topics'))).map((f): [LookupSource, string] => ['notes', `${ROOT}/notes/topics/${f}`]),
    ['plan', `${ROOT}/plan.md`],
    ['decisions', `${ROOT}/decisions.md`],
    ['knowledge', `${ROOT}/knowledge/index.md`],
    ...(await mdIn(path.join(cwd, ROOT, 'knowledge', 'modules'))).map((f): [LookupSource, string] => ['knowledge', `${ROOT}/knowledge/modules/${f}`]),
    ...(await mdIn(path.join(cwd, ROOT, 'knowledge', 'areas'))).map((f): [LookupSource, string] => ['knowledge', `${ROOT}/knowledge/areas/${f}`]),
  ];
  const files: LookupFile[] = [];
  for (const [source, file] of wanted) {
    const text = await readOrNull(path.join(cwd, ...file.split('/')));
    if (text !== null) files.push({ source, file, text });
  }
  return files;
}

/** `<name> lookup <keyword…> [--json]`: read-only; no keyword of 2+ characters → exit 2. */
export async function lookupCommand(o: { cwd: string; io: Io; words: readonly string[]; json: boolean }): Promise<number> {
  const words = parseKeywords(o.words);
  if (words.length === 0) {
    o.io.stderr.write(`${symbols.error} give at least one keyword of 2 or more characters — usage: lookup <keyword…>\n`);
    return 2;
  }
  const report = buildLookup({ words, files: await collect(o.cwd) });
  if (o.json) {
    o.io.stdout.write(`${JSON.stringify(report)}\n`);
    return 0;
  }
  const out: string[] = [];
  if (report.where !== null) out.push(report.where);
  for (const s of report.sources) {
    out.push(`## ${s.name}: ${s.total === 0 ? 'none' : `${String(s.total)} hit(s)${s.total > s.hits.length ? `, top ${String(s.hits.length)}` : ''}`}`);
    for (const h of s.hits) out.push(`${h.file}:${String(h.line)}: ${h.text}`);
  }
  o.io.stdout.write(`${out.join('\n')}\n`);
  return 0;
}
