import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/temp.js';

// README centred on what sets maestrokit apart: a short top part (why, quick start, flows),
// then the reference details folded in <details> blocks, with no fact lost.

const readme = async (): Promise<string> => (await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8')).replace(/\r\n/g, '\n');

/** The text of `## <title>` up to the next `## ` heading. */
async function section(title: string): Promise<string> {
  const text = await readme();
  const start = text.indexOf(`\n## ${title}\n`);
  expect(start, `no "## ${title}" section`).toBeGreaterThanOrEqual(0);
  const rest = text.slice(start + 1);
  const end = rest.indexOf('\n## ', 1);
  return end === -1 ? rest : rest.slice(0, end);
}

/** Lines inside ``` blocks of `text`. */
function codeLines(text: string): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('```')) inBlock = !inBlock;
    else if (inBlock) out.push(line.trim());
  }
  return out;
}

/** Index (0-based line) where the reference part starts: the first `<details>` or `## Reference`, or -1. */
function referenceStart(lines: string[]): number {
  return lines.findIndex((l) => /^\s*<details\b/.test(l) || /^## Reference\s*$/.test(l));
}

/** Top-level bullets of `text` (a bullet's wrapped lines are joined to it). */
function bullets(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (/^[-*] /.test(line)) out.push(line.slice(2));
    else if (/^\s+\S/.test(line) && out.length > 0 && !line.trim().startsWith('```')) out[out.length - 1] += ` ${line.trim()}`;
  }
  return out;
}

describe('README — top part', () => {
  it('AC1: the reference part (first <details> or ## Reference) starts within the first 90 lines', async () => {
    const lines = (await readme()).split('\n');
    const start = referenceStart(lines);
    expect(start, 'no <details> block and no ## Reference heading').toBeGreaterThanOrEqual(0);
    expect(start, `top part is ${start} lines`).toBeLessThanOrEqual(90);
  });

  it('AC1: the top part holds Why maestrokit, Quick start, the flows and What it never does, in that order', async () => {
    const lines = (await readme()).split('\n');
    const top = lines.slice(0, Math.max(referenceStart(lines), 0));
    const at = (re: RegExp): number => top.findIndex((l) => re.test(l));
    const why = at(/^## Why maestrokit\s*$/);
    const quick = at(/^## Quick start\s*$/);
    const flows = at(/^## .*flows?\b/i);
    const never = at(/^## What it never does\s*$/);
    expect([why, quick, never].every((i) => i >= 0), 'a top-part section is missing or folded').toBe(true);
    expect(flows, 'no flows section in the top part').toBeGreaterThan(quick);
    expect(why).toBeLessThan(quick);
    expect(never).toBeGreaterThan(flows);
  });
});

describe('README — Why maestrokit', () => {
  it('AC2: Why maestrokit is a bullet list with at least six bullets', async () => {
    const why = await section('Why maestrokit');
    expect(bullets(why).length).toBeGreaterThanOrEqual(6);
  });

  it.each([
    ['an independent tester writes the tests first', [/tester/i, /independent|separate/i, /acceptance criteria|tests? first|before (any )?code/i]],
    ['gates you approve (requirements, plan; one for a fix)', [/approve|gate/i, /requirements/i, /plan/i]],
    ['knowledge tree and generated code map', [/knowledge tree/i, /code map/i]],
    ['files land in the agreed folder (structure map)', [/structure map/i]],
    ['small context (lean skills, small handoff files)', [/context/i, /lean|small|short|little/i]],
    ['asks instead of guessing, never commits', [/\bask/i, /never commits?/i]],
  ] as const)('AC2: one bullet names: %s', async (_topic, patterns) => {
    const list = bullets(await section('Why maestrokit'));
    const hit = list.find((b) => patterns.every((re) => re.test(b)));
    expect(hit, `no bullet matches ${patterns.map(String).join(' + ')}`).toBeDefined();
  });
});

describe('README — Quick start', () => {
  it('AC3: Quick start runs npx maestrokit@beta init in a code block', async () => {
    expect(codeLines(await section('Quick start'))).toContain('npx maestrokit@beta init');
  });

  it('AC3: Quick start shows a /mk-feat request with a description', async () => {
    const quick = await section('Quick start');
    expect(quick).toMatch(/\/mk-feat [A-Za-z]/);
  });

  it('AC3: Quick start names the Codex form $mk-feat', async () => {
    expect(await section('Quick start')).toContain('$mk-feat');
  });

  it('AC3: Quick start has one requirements line naming Node 22.12, git and an agent', async () => {
    const quick = await section('Quick start');
    const line = quick.split('\n').find((l) => /22\.12/.test(l));
    expect(line, 'no line naming Node 22.12').toBeDefined();
    expect(line).toMatch(/node/i);
    expect(line).toMatch(/\bgit\b/i);
    expect(line).toMatch(/agent|Claude Code/i);
  });
});

describe('README — @beta in examples', () => {
  it('AC4: no npx maestrokit init / update without @beta anywhere', async () => {
    const bad = (await readme()).split('\n').filter((l) => /npx maestrokit (init|update)\b/.test(l));
    expect(bad).toEqual([]);
  });

  it('AC4: init and update with flags use @beta too (e.g. --agent)', async () => {
    const text = await readme();
    expect(text).toMatch(/npx maestrokit@beta init --agent \w/);
    expect(text).toMatch(/npx maestrokit@beta update --agent /);
  });

  it('AC4: helper commands keep plain npx maestrokit (detect, uninstall)', async () => {
    const text = await readme();
    expect(text).toContain('npx maestrokit detect');
    expect(text).toContain('npx maestrokit uninstall');
  });
});

describe('README — folded reference keeps the facts', () => {
  it.each([
    ['every agent install command', ['npx maestrokit@beta init --agent codex', 'npx maestrokit@beta init --agent both', 'npx maestrokit@beta init --agent antigravity', 'npx maestrokit@beta init --agent cursor']],
    ['tester-model notes', ['testerModel: inherit', 'testerModel: sonnet', 'CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1', '`inherit`, `flash` or `pro`', '`inherit` or a model ID']],
    ['the .cursor/permissions.json example', ['.cursor/permissions.json', '"terminalAllowlist"']],
    ['update --agent, --force and uninstall', ['update --agent', 'update --force', 'npx maestrokit uninstall', 'npm uninstall -g maestrokit']],
    ['config.yml commands:, .git/info/exclude', ['`commands:`', 'test_related', '.git/info/exclude']],
    ['the known limits of each experimental agent', ['Known limits', '.codex/rules/', 'cannot hide a skill', '`read_file`', '`grok`']],
  ] as const)('AC5: still states %s', async (_what, facts) => {
    const text = await readme();
    const missing = facts.filter((f) => !text.includes(f));
    expect(missing).toEqual([]);
  });

  it('AC5: the reference topics come after the top part (commands, install, approvals, agents, Codex, Antigravity, Cursor)', async () => {
    const text = await readme();
    const lines = text.split('\n');
    const start = referenceStart(lines);
    expect(start, 'no reference part').toBeGreaterThanOrEqual(0);
    const ref = lines.slice(start).join('\n');
    for (const topic of [/\bCommands\b/, /What gets installed/, /Approval prompts/, /Supported agents/, /Codex/, /Antigravity/, /Cursor/]) {
      expect(ref, `reference part lacks ${String(topic)}`).toMatch(topic);
    }
    expect(ref).toMatch(/\| `--agent` \|/);
  });
});

describe('README — <details> blocks', () => {
  it('AC6: there is at least one <details> block and each is closed, with no nesting left open', async () => {
    let depth = 0;
    let opened = 0;
    for (const line of (await readme()).split('\n')) {
      depth += (line.match(/<details\b/g) ?? []).length;
      opened += (line.match(/<details\b/g) ?? []).length;
      depth -= (line.match(/<\/details>/g) ?? []).length;
      expect(depth, `</details> before <details>: ${line}`).toBeGreaterThanOrEqual(0);
    }
    expect(opened).toBeGreaterThan(0);
    expect(depth, 'unclosed <details>').toBe(0);
  });

  it('AC6: every <details> is followed by a one-line <summary>…</summary>', async () => {
    const lines = (await readme()).split('\n');
    const opens = lines.map((l, i) => [l, i] as const).filter(([l]) => /<details\b/.test(l));
    expect(opens.length).toBeGreaterThan(0);
    for (const [line, i] of opens) {
      const next = [line.replace(/.*<details[^>]*>/, ''), lines[i + 1] ?? ''].find((s) => s.trim() !== '') ?? '';
      expect(next, `line ${i + 1}: no <summary> after <details>`).toMatch(/^\s*<summary>.+<\/summary>\s*$/);
    }
  });

  it('AC6: a blank line follows each </summary> so the Markdown inside renders', async () => {
    const lines = (await readme()).split('\n');
    lines.forEach((l, i) => {
      if (/<\/summary>\s*$/.test(l)) expect(lines[i + 1]?.trim(), `line ${i + 2} after </summary> is not blank`).toBe('');
    });
  });

  it('AC6: code fences are balanced and none crosses a <details> boundary', async () => {
    let inFence = false;
    for (const [i, line] of (await readme()).split('\n').entries()) {
      if (line.trim().startsWith('```')) inFence = !inFence;
      else if (/<\/?details\b/.test(line)) expect(inFence, `line ${i + 1}: <details> tag inside a code fence`).toBe(false);
    }
    expect(inFence, 'unclosed code fence').toBe(false);
  });
});

describe('README — /mk-fix paragraph', () => {
  it('AC7: no table describes the /mk-fix flow (no Debugger row, no /mk-fix flow heading)', async () => {
    const text = await readme();
    const tableRows = text.split('\n').filter((l) => l.trim().startsWith('|'));
    expect(tableRows.filter((r) => /Debugger|reproduce/i.test(r))).toEqual([]);
    expect(text).not.toMatch(/^#+ How a `\/mk-fix` flow runs/m);
  });

  it('AC7: one paragraph gives the /mk-fix steps: reproduce, root cause and fix, one approval, tester checks', async () => {
    const paragraphs = (await readme()).split(/\n\s*\n/).filter((p) => !/^\s*[|#`<-]/.test(p));
    const fix = paragraphs.find((p) => p.includes('/mk-fix') && /reproduc/i.test(p));
    expect(fix, 'no paragraph describing /mk-fix').toBeDefined();
    expect(fix).toMatch(/root cause|cause/i);
    expect(fix).toMatch(/approve/i);
    expect(fix).toMatch(/once|one gate|single gate|one approval/i);
    expect(fix).toMatch(/tester/i);
  });

  it('AC7: the /mk-feat flow table stays, with both gates', async () => {
    const section_ = await section('How a `/mk-feat` flow runs');
    expect(section_).toMatch(/^\| ① \| you \|/m);
    expect(section_).toMatch(/^\| ② \| you \|/m);
    expect(section_).toMatch(/Tester/);
  });
});
