export interface StatusInfo {
  readonly base: string | null;
  /** the `Started: <ISO 8601>` line, as written */
  readonly started: string | null;
  /** a `| C5 … |` row whose last cell is not `done`, `stopped` or `skipped` */
  readonly openC5: boolean;
  readonly decisionsAtStart: string[];
  /** the reason of a `Notes: none — <reason>` line */
  readonly notesNone: string | null;
  /** the reason of a `Knowledge: none — <reason>` line */
  readonly knowledgeNone: string | null;
}

/** Reads the lines of a part's `status.md` the close check cares about. */
export function parseStatus(text: string): StatusInfo {
  const base = /^Base:\s*(\S+)/m.exec(text)?.[1] ?? null;
  const started = /^Started:[ \t]*(\S+)/m.exec(text)?.[1] ?? null;
  const ids = /^Decisions at start:[ \t]*(.*)$/m.exec(text)?.[1] ?? '';
  const notesNone = /^Notes: none — (.+)$/m.exec(text)?.[1]?.trim() ?? null;
  const knowledgeNone = /^Knowledge: none — (.+)$/m.exec(text)?.[1]?.trim() ?? null;
  const openC5 = text.split(/\r?\n/).some((line) => {
    if (!/^\|\s*C5\b/.test(line)) return false;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|');
    return !/^(done|stopped|skipped)\b/i.test((cells.at(-1) ?? '').trim());
  });
  return { base, started, openC5, decisionsAtStart: ids.split(/[,\s]+/).filter((s) => s !== ''), notesNone, knowledgeNone };
}

/** The IDs with no `| <ID> |` row in the decisions file (all of them when the file is missing). */
export function lostDecisions(idsAtStart: readonly string[], decisionsText: string | null): string[] {
  const present = new Set([...(decisionsText ?? '').matchAll(/^[ \t]*\|[ \t]*([^|\s]+)[ \t]*\|/gm)].map((m) => m[1]));
  return idsAtStart.filter((id) => !present.has(id));
}

/** true when the plan keeps its `| ID | Item |` table header. */
export function planHasHeader(planText: string | null): boolean {
  return planText !== null && /\|\s*ID\s*\|\s*Item\s*\|/.test(planText);
}
