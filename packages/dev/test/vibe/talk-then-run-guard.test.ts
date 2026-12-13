import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { flowProject, type FlowProject } from './flow-tools-helpers.js';
import { HAS_VIBE } from './helpers.js';

// A part whose C5 row is done, stopped or skipped is closed; run.md holds a chain that the stop guard keeps open until Paused:.
// The guard is run as a process with JSON on stdin, as Claude Code (CLAUDE_PROJECT_DIR) and Codex (installed copy, no env) run it.
const SOURCE = repoPath('packages/vibe/hooks/flow-guard.mjs');
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

const ONE = '2026-12-12-one';
const TWO = '2026-12-12-two';
const THREE = '2026-12-12-three';

interface Hook {
  readonly exitCode: number | undefined;
  readonly stdout: string;
  readonly json: Record<string, unknown> | null;
}
type Variant = 'claude' | 'codex';

async function project(): Promise<string> {
  const dir = await makeTempDir('mk-chain-');
  cleanup.push(dir);
  return dir;
}

/** A status.md with the step table; `c5` is the state of the C5 row. */
async function part(dir: string, name: string, c5: string, steps: readonly string[] = ['done']): Promise<void> {
  const rows = steps.map((s, i) => `| C${i + 1} step | tester | ${s} |`);
  const text = [`# ${name}`, 'Base: abc1234', '', '| Step | Who | State |', '|---|---|---|', ...rows, `| C5 close | main | ${c5} |`, ''].join('\n');
  const folder = path.join(dir, '.maestrokit', 'specs', name);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'status.md'), text);
}

/** The run.md shape: Tester:, Started:, Next:, the table header, one row per part, an optional Paused: line. */
function runMd(rows: readonly [string, string][], paused?: string): string {
  return [
    '# Run',
    'Tester: yes',
    'Started: 2026-12-12T10:00:00Z',
    `Next: ${rows.find(([, s]) => s !== 'done')?.[0] ?? 'close'} — start the part — read: .maestrokit/specs/`,
    ...(paused === undefined ? [] : [`Paused: ${paused}`]),
    '',
    '| Part | State | Minutes | Commit | Note |',
    '|---|---|---|---|---|',
    ...rows.map(([p, s]) => `| ${p} | ${s} | ${s === 'done' ? '12' : ''} | ${s === 'done' ? 'abc1234' : ''} | |`),
    '',
  ].join('\n');
}
async function writeRun(dir: string, text: string): Promise<void> {
  await mkdir(path.join(dir, '.maestrokit'), { recursive: true });
  await writeFile(path.join(dir, '.maestrokit', 'run.md'), text);
}

async function hook(variant: Variant, dir: string, mode: string, stdin: Record<string, unknown>): Promise<Hook> {
  let script = SOURCE;
  const env = { ...process.env } as Record<string, string | undefined>;
  if (variant === 'codex') {
    script = path.join(dir, '.maestrokit', 'hooks', 'flow-guard.mjs');
    await mkdir(path.dirname(script), { recursive: true });
    await copyFile(SOURCE, script);
    delete env.CLAUDE_PROJECT_DIR;
  } else env.CLAUDE_PROJECT_DIR = dir;
  const r = await execa(process.execPath, [script, mode], { cwd: dir, env, extendEnv: false, input: JSON.stringify({ session_id: 's1', cwd: dir, ...stdin }), reject: false, timeout: 15_000 });
  const stdout = String(r.stdout ?? '').trim();
  let json: Record<string, unknown> | null;
  try {
    json = stdout === '' ? null : (JSON.parse(stdout) as Record<string, unknown>);
  } catch {
    json = null;
  }
  return { exitCode: r.exitCode, stdout, json };
}
const stop = (v: Variant, dir: string): Promise<Hook> => hook(v, dir, 'stop', { hook_event_name: 'Stop', stop_hook_active: false });
const prompt = (v: Variant, dir: string, text = 'hello'): Promise<Hook> => hook(v, dir, 'prompt', { hook_event_name: 'UserPromptSubmit', prompt: text });
const context = (h: Hook): string => {
  const c = ((h.json?.hookSpecificOutput ?? {}) as Record<string, unknown>).additionalContext;
  return typeof c === 'string' ? c : '';
};

describe.skipIf(!HAS_VIBE).each(['claude', 'codex'] as const)('AC13: a stopped or skipped part is closed for the guard (%s)', (v) => {
  it.each(['stopped', 'skipped'])('AC13: a part with C5 %s and an unfinished step does not block the stop hook', async (c5) => {
    const dir = await project();
    await part(dir, ONE, c5, ['done', 'in-progress']);
    const h = await stop(v, dir);
    expect(h.exitCode).toBe(0);
    expect(h.stdout, c5).toBe('');
  });

  it.each(['stopped', 'skipped'])('AC13: a part with C5 %s is not listed by the prompt hook', async (c5) => {
    const dir = await project();
    await part(dir, ONE, c5, ['waiting']);
    const h = await prompt(v, dir);
    expect(h.exitCode).toBe(0);
    expect(h.stdout, c5).toBe('');
  });

  it('AC13: a stopped part does not hide a later open part: the open one still blocks and is listed', async () => {
    const dir = await project();
    await part(dir, ONE, 'stopped', ['in-progress']);
    await part(dir, TWO, 'todo', ['in-progress']);
    const b = await stop(v, dir);
    expect(b.json?.decision).toBe('block');
    expect(String(b.json?.reason)).toContain(TWO);
    const ctx = context(await prompt(v, dir));
    expect(ctx).toContain(TWO);
    expect(ctx).not.toContain(ONE);
  });
});

describe.skipIf(!HAS_VIBE).each(['claude', 'codex'] as const)('AC13: run.md keeps a chain open for the stop hook (%s)', (v) => {
  it.each(['todo', 'in-progress'])('AC13: a %s row and no Paused: line → block, the reason names run.md or the part', async (state) => {
    const dir = await project();
    await part(dir, ONE, 'done');
    await writeRun(dir, runMd([[ONE, 'done'], [TWO, state]]));
    const h = await stop(v, dir);
    expect(h.exitCode).toBe(0);
    expect(h.json?.decision).toBe('block');
    expect(String(h.json?.reason)).toMatch(new RegExp(`run\\.md|${TWO}`));
  });

  it('AC13: a Paused: line → no block', async () => {
    const dir = await project();
    await part(dir, ONE, 'done');
    await writeRun(dir, runMd([[ONE, 'done'], [TWO, 'todo']], '2026-12-12T11:00:00Z'));
    const h = await stop(v, dir);
    expect(h.exitCode).toBe(0);
    expect(h.stdout).toBe('');
  });

  it('AC13: every row done, stopped or skipped → no block', async () => {
    const dir = await project();
    await part(dir, ONE, 'done');
    await part(dir, TWO, 'stopped');
    await part(dir, THREE, 'skipped');
    await writeRun(dir, runMd([[ONE, 'done'], [TWO, 'stopped'], [THREE, 'skipped']]));
    const h = await stop(v, dir);
    expect(h.exitCode).toBe(0);
    expect(h.stdout).toBe('');
  });

  it('AC13: a chain that is open does not loop: stop_hook_active true → no block', async () => {
    const dir = await project();
    await writeRun(dir, runMd([[ONE, 'todo']]));
    const h = await hook(v, dir, 'stop', { hook_event_name: 'Stop', stop_hook_active: true });
    expect(h.stdout).toBe('');
  });

  it('AC13: the prompt hook names the open chain (run.md, the open part and its Next:)', async () => {
    const dir = await project();
    await part(dir, ONE, 'done');
    await writeRun(dir, runMd([[ONE, 'done'], [TWO, 'todo'], [THREE, 'todo']]));
    const ctx = context(await prompt(v, dir, 'stop'));
    expect(ctx).toContain('run.md');
    expect(ctx).toContain(TWO);
    expect(ctx).toContain(THREE);
    expect(ctx).toMatch(/Paused:/);
  });

  it('AC13: a chain with every row closed is not mentioned by the prompt hook', async () => {
    const dir = await project();
    await part(dir, ONE, 'done');
    await writeRun(dir, runMd([[ONE, 'done'], [TWO, 'stopped']]));
    expect((await prompt(v, dir)).stdout).toBe('');
  });
});

describe.skipIf(!HAS_VIBE)('AC16: the prompt text has cases for answering a waiting step and for "continue"', () => {
  it('AC16: a waiting step → the text says what an answer to it means and what "continue" means', async () => {
    const dir = await project();
    await part(dir, ONE, 'todo', ['waiting']);
    const ctx = context(await prompt('claude', dir, 'yes, the first option'));
    expect(ctx).toContain(ONE);
    expect(ctx).toMatch(/answer|repl(y|ies)/i);
    expect(ctx).toMatch(/waiting/i);
    expect(ctx).toMatch(/continue/i);
  });

  it('AC12: the "continue" case sends the assistant to run.md Next: first (a chain), then the part\'s status.md Next:', async () => {
    const dir = await project();
    await part(dir, ONE, 'todo', ['in-progress']);
    await writeRun(dir, runMd([[ONE, 'in-progress']]));
    const ctx = context(await prompt('claude', dir, 'continue'));
    expect(ctx).toMatch(/run\.md/);
    expect(ctx).toMatch(/Next:/);
    expect(ctx).toMatch(/status\.md/);
  });
});

describe.skipIf(!HAS_VIBE)('AC13: close-check treats a stopped or skipped part as closed', () => {
  async function fp(): Promise<FlowProject> {
    const p = await flowProject();
    cleanup.push(p.root, p.env.HOME ?? '');
    return p;
  }
  /** Same layout as the open part of the other tests, with any C5 state. */
  async function status(p: FlowProject, name: string, c5: string): Promise<void> {
    await p.write(
      `.maestrokit/specs/${name}/status.md`,
      [`# ${name}`, `Base: ${p.base}`, '', '| Step | Who | State |', '|---|---|---|', '| C1 tests | tester | done |', `| C5 close | main | ${c5} |`, ''].join('\n'),
    );
  }

  it.each(['stopped', 'skipped'])('AC13: the only part has C5 %s → exit 2 "no open part", as for a done part', async (c5) => {
    const p = await fp();
    await status(p, ONE, c5);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(2);
    expect(r.stderr).toMatch(/no open part/i);
    expect(r.stderr).not.toMatch(/several open parts/i);
  });

  it('AC13: one open part beside a stopped and a skipped one → no "several open parts"; it checks the open one', async () => {
    const p = await fp();
    await status(p, ONE, 'stopped');
    await status(p, TWO, 'skipped');
    await status(p, THREE, 'todo');
    await p.touch('.maestrokit/notes/index.md', 120);
    const r = await p.run(['close-check']);
    expect(r.stderr).not.toMatch(/several open parts/i);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC13: two open parts beside a stopped one are still "several open parts" and the stopped one is not named', async () => {
    const p = await fp();
    await status(p, ONE, 'stopped');
    await status(p, TWO, 'todo');
    await status(p, THREE, 'todo');
    const r = await p.run(['close-check']);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain(TWO);
    expect(r.stderr).toContain(THREE);
    expect(r.stderr).not.toContain(ONE);
  });
});

describe.skipIf(!HAS_VIBE).each(['claude', 'codex'] as const)('AC13: an open chain and a part that asks the user (%s)', (v) => {
  it.each([
    ['waiting', false],
    ['blocked', false],
    ['paused', true],
  ] as const)('AC13: a part step %s beside an open chain → block is %s', async (step, blocks) => {
    const dir = await project();
    await part(dir, ONE, 'todo', ['done', step]);
    await writeRun(dir, runMd([[ONE, 'in-progress'], [TWO, 'todo']]));
    const h = await stop(v, dir);
    expect(h.exitCode).toBe(0);
    if (blocks) expect(h.json?.decision, h.stdout).toBe('block');
    else expect(h.stdout, step).toBe('');
  });
});

describe.skipIf(!HAS_VIBE)('AC13: close-check says plan.md is missing, not that it lost its header', () => {
  it('AC13: no plan.md → a "missing" message, no "lost its table header"', async () => {
    const p = await flowProject();
    cleanup.push(p.root, p.env.HOME ?? '');
    await p.status(ONE);
    await p.remove('.maestrokit/plan.md');
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(r.stderr + r.stdout).toMatch(/plan\.md is missing/);
    expect(r.stderr + r.stdout).not.toMatch(/lost its table header/);
  });
});
