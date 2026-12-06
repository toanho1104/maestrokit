import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listTree, REPO_ROOT } from '../helpers/temp.js';

// stack-free core — product skills and commands name no stack; step 0 asks once for a missing command
// (BR5, BR6; AC7, AC8).

/** Product text folders; tech/ (stack knowledge) is out, and so are the structure-first references. */
const PRODUCT_DIRS = ['commands', 'agents', 'shared', 'rules'];
const EXEMPT = (rel: string): boolean => rel.startsWith('shared/mk-plan/references/');

/** Stack names, stack files and stack.yaml keys (BR6). */
const STACK_SPECIFIC: readonly RegExp[] = [
  /react[ -]native/i,
  /\bRN\b/,
  /\bexpo\b/i,
  /\beas\b/,
  /flutter/i,
  /\bdart\b/i,
  /pubspec/i,
  /\.d\.ts\b/,
  /\bjest\b/i,
  /\brn-testing\b/,
  /stack\.yaml/,
  /\b(extra_)?core_skills\b/,
  /\btest_detect\b/,
  /\btest_all\b/,
  /\blibrary_api_source\b/,
  /\ballow_commands\b/,
];

/**
 * Developer 12-03 (plan §Step 3 NEEDS-CONFIRMATION): R6's release-command examples stay — a safety rule (R7).
 * Only the parenthesised list after "Never run release or store commands" in rules/mk-rules.md is exempt; the rest of the line is checked.
 */
const R6_RELEASE_EXAMPLES = /Never run release or store commands \([^)]*\)/;
function checkedText(rel: string, line: string): string {
  return rel === 'rules/mk-rules.md' && line.startsWith('- **R6 ') ? line.replace(R6_RELEASE_EXAMPLES, '') : line;
}

async function productTextFiles(): Promise<string[]> {
  const out: string[] = [];
  for (const top of PRODUCT_DIRS) {
    for (const rel of await listTree(path.join(REPO_ROOT, top))) {
      const full = `${top}/${rel}`;
      if (rel.endsWith('.md') && !EXEMPT(full)) out.push(full);
    }
  }
  return out;
}
const read = async (rel: string): Promise<string> => (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');

describe('product text is stack-neutral (AC7, BR6)', () => {
  it('AC7: no skill, command, agent or rule outside tech/ and the structure-first references names a stack', async () => {
    const hits: string[] = [];
    for (const rel of await productTextFiles()) {
      (await read(rel)).split('\n').forEach((line, i) => {
        const text = checkedText(rel, line);
        const re = STACK_SPECIFIC.find((r) => r.test(text));
        if (re !== undefined) hits.push(`${rel}:${String(i + 1)} ${String(re)}`);
      });
    }
    expect(hits).toEqual([]);
  });
});

describe('step 0 asks once for a missing command (AC7, BR5)', () => {
  it.each(['mk-feat', 'mk-feat-notest', 'mk-fix', 'mk-fix-notest'])(
    'AC7: commands/%s.md — on "no command", ask once and write .maestrokit/config.yml',
    async (name) => {
      const lines = (await read(`commands/${name}.md`)).split('\n').filter((l) => /no command/.test(l));
      expect(lines.some((l) => /config\.yml/.test(l) && /\bonce\b/i.test(l) && /\bask/i.test(l))).toBe(true);
    },
  );
});

/** The 8 files the plan rewrites (T6); 28160 bytes before (plan T6, measured at base 2f5ceb1). */
const MEASURED = [
  'shared/mk-implement/SKILL.md',
  'shared/mk-plan/SKILL.md',
  'commands/mk-feat.md',
  'commands/mk-feat-notest.md',
  'commands/mk-fix.md',
  'commands/mk-fix-notest.md',
  'agents/tester/mk-tester.md',
  'rules/mk-rules.md',
];
const BYTES_BEFORE = 28160;

describe('token measure (AC8)', () => {
  it('AC8: the rewritten files grow by at most 10 % in bytes', async () => {
    let total = 0;
    for (const rel of MEASURED) total += (await stat(path.join(REPO_ROOT, ...rel.split('/')))).size;
    expect(total).toBeLessThanOrEqual(Math.floor(BYTES_BEFORE * 1.1));
  });
});
