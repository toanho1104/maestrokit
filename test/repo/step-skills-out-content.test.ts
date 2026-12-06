import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasRepoFile, REPO_ROOT } from '../helpers/temp.js';

// Step skills out of the skill menus: product and internal text (BR3, BR7; AC3, AC6, AC7).

const read = async (rel: string): Promise<string> => (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');
const lineWith = (text: string, ...res: RegExp[]): string | undefined => text.split('\n').find((l) => res.every((re) => re.test(l)));

/** Markdown files under a repo folder, repo-relative POSIX. */
async function markdownUnder(top: string): Promise<string[]> {
  const entries = await readdir(path.join(REPO_ROOT, top), { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => path.relative(REPO_ROOT, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
}

/** A step skill named by a skill-folder path (Claude Code or Codex), or the generic `<skill>` placeholder there. */
const STEP_IN_SKILL_FOLDER = /\.(claude|agents)\/skills\/(mk-[a-z-]+|<skill>)\//;
const PRIVATE = hasRepoFile('docs/overview.md'); // docs/ and the internal flow are not in the public copy

describe('product text names step skills by .maestrokit/steps/ (BR3, AC3)', () => {
  it('AC3: no product file (commands, agents, rules, shared, tech, README, overview) names a step skill under .claude/skills/ or .agents/skills/', async () => {
    const files = [
      ...(await markdownUnder('commands')),
      ...(await markdownUnder('agents')),
      ...(await markdownUnder('rules')),
      ...(await markdownUnder('shared')),
      ...(await markdownUnder('tech')),
      'README.md',
      ...(PRIVATE ? ['docs/overview.md'] : []),
    ];
    const hits: string[] = [];
    for (const rel of files) {
      for (const [i, l] of (await read(rel)).split('\n').entries()) if (STEP_IN_SKILL_FOLDER.test(l)) hits.push(`${rel}:${String(i + 1)}`);
    }
    expect(hits).toEqual([]);
  });

  it.each([['commands/mk-feat.md'], ['commands/mk-fix.md']])('AC3: %s "Read each step\'s skill" names `.maestrokit/steps/<skill>/SKILL.md`', async (rel) => {
    const line = lineWith(await read(rel), /Read each step's skill/);
    expect(line, 'no "Read each step\'s skill" line').toBeDefined();
    expect(line).toContain('`.maestrokit/steps/<skill>/SKILL.md`');
  });
});

describe.skipIf(!hasRepoFile('.claude/commands/feat.md'))('internal mirror: step skills in docs/dev/steps/ (BR7, AC6)', () => {
  const STEPS = ['clarify', 'plan', 'implement', 'knowledge', 'debug', 'test'];
  const COMMANDS = ['feat', 'feat-notest', 'fix', 'fix-notest', 'learn-shallow', 'learn-deep'];
  const INTERNAL_STEP_PATH = new RegExp(`\\.claude/skills/(${STEPS.join('|')}|<skill>)/`);

  it('AC6: docs/dev/steps/<6>/SKILL.md exist; .claude/skills/ holds only cli-ux, node-ts, npm-release, testing-vitest', async () => {
    for (const name of STEPS) expect(hasRepoFile(`docs/dev/steps/${name}/SKILL.md`), name).toBe(true);
    const dirs = (await readdir(path.join(REPO_ROOT, '.claude', 'skills'), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    expect(dirs).toEqual(['cli-ux', 'node-ts', 'npm-release', 'testing-vitest']);
  });

  it('AC6: the internal commands (learn-* still commands) name no step skill under .claude/skills/; feat / fix read `docs/dev/steps/<skill>/SKILL.md`', async () => {
    for (const name of COMMANDS) {
      const t = await read(`.claude/commands/${name}.md`);
      expect(INTERNAL_STEP_PATH.exec(t)?.[0], name).toBeUndefined();
    }
    for (const name of ['feat', 'fix']) {
      expect(lineWith(await read(`.claude/commands/${name}.md`), /Read each step's skill/), name).toContain('`docs/dev/steps/<skill>/SKILL.md`');
    }
    expect(await read('.claude/commands/learn-shallow.md')).toContain('docs/dev/steps/knowledge/SKILL.md');
  });

  it('AC6: the tester agent reads docs/dev/steps/test/SKILL.md (and still the testing-vitest skill); CLAUDE.md and docs/dev/README.md name docs/dev/steps/', async () => {
    const tester = await read('.claude/agents/tester.md');
    expect(tester).toContain('docs/dev/steps/test/SKILL.md');
    expect(tester).toContain('.claude/skills/testing-vitest/SKILL.md');
    expect(INTERNAL_STEP_PATH.exec(tester)?.[0]).toBeUndefined();
    expect(lineWith(await read('CLAUDE.md'), /\/feat/, /docs\/dev\/steps\//), 'CLAUDE.md Building line').toBeDefined();
    expect(await read('docs/dev/README.md')).toContain('docs/dev/steps/');
  });
});

/** Base commit of this change (status.md), when the history holds it (not in the public copy). */
const BASE = 'f4806c8';
/** The commit that landed the change (squashed on dev). */
const AFTER = '891bf3a';
function baseText(rel: string, rev: string = BASE): string | null {
  try {
    return execFileSync('git', ['show', `${rev}:${rel}`], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}
const HAS_BASE = baseText('commands/mk-feat.md') !== null && baseText('commands/mk-feat.md', AFTER) !== null;

describe.skipIf(!HAS_BASE)('token measure: flow commands do not grow (AC7)', () => {
  // `.claude/skills/` (15 chars) → `.maestrokit/steps/` (18 chars): +3 bytes per step path, nothing else.
  // Measured on that change itself (BASE → AFTER), so later approved growth of the commands does not break it.
  it('AC7: the step-skills-out change grew each flow command by at most 3 bytes per .maestrokit/steps/ path; the commands still name it', async () => {
    for (const name of ['mk-feat', 'mk-fix', 'mk-learn-shallow', 'mk-learn-deep']) {
      const rel = `commands/${name}.md`;
      const now = await read(rel);
      expect(now.split('.maestrokit/steps/').length - 1, `${rel} names no .maestrokit/steps/ path`).toBeGreaterThan(0);
      const before = Buffer.from((baseText(rel) ?? '').replace(/\r\n/g, '\n'), 'utf8');
      const afterText = (baseText(rel, AFTER) ?? '').replace(/\r\n/g, '\n');
      const after = Buffer.from(afterText, 'utf8');
      const paths = afterText.split('.maestrokit/steps/').length - 1;
      expect(paths, `${rel} at ${AFTER} names no .maestrokit/steps/ path`).toBeGreaterThan(0);
      expect(after.length, `${rel}: ${String(before.length)} → ${String(after.length)} bytes`).toBeLessThanOrEqual(before.length + 3 * paths);
    }
  });
});
