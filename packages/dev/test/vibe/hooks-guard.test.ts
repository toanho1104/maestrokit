import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { HAS_VIBE } from './helpers.js';

// AC3-AC6: the hook script flow-guard.mjs, run like Claude Code runs it: `node <script> <mode>` with JSON on stdin.
// Skipped only in the public copy (no packages/vibe); with the package present a missing script fails.
const SCRIPT = repoPath('packages/vibe/hooks/flow-guard.mjs');
const PART = '2026-12-09-demo';
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function project(): Promise<string> {
  const dir = await makeTempDir('mk-hook-');
  cleanup.push(dir);
  return dir;
}

/** A status.md with the vibe step table; `states` are the C1..C3 states, C5 is open unless `c5` is 'done'. */
async function part(dir: string, name: string, states: readonly string[], c5 = 'todo'): Promise<void> {
  const rows = states.map((s, i) => `| C${i + 1} step | tester | ${s} |`);
  const text = [`# ${name}`, 'Base: abc1234', '', '| Step | Who | State |', '|---|---|---|', ...rows, `| C5 close | main | ${c5} |`, ''].join('\n');
  const folder = path.join(dir, '.maestrokit', 'specs', name);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'status.md'), text);
}

interface Hook {
  readonly exitCode: number | undefined;
  readonly stdout: string;
  readonly json: Record<string, unknown> | null;
}

async function hook(dir: string, mode: string, stdin: unknown): Promise<Hook> {
  const input = typeof stdin === 'string' ? stdin : JSON.stringify(stdin);
  const r = await execa(process.execPath, [SCRIPT, mode], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, extendEnv: false, input, reject: false, timeout: 15_000 });
  const stdout = String(r.stdout ?? '').trim();
  let json: Record<string, unknown> | null;
  try {
    json = stdout === '' ? null : (JSON.parse(stdout) as Record<string, unknown>);
  } catch {
    json = null;
  }
  return { exitCode: r.exitCode, stdout, json };
}

const specific = (h: Hook): Record<string, unknown> => (h.json?.hookSpecificOutput ?? {}) as Record<string, unknown>;

describe.skipIf(!HAS_VIBE)('AC3: stop guard', () => {
  it('AC3: a step in-progress → block, the reason names the part and the step', async () => {
    const dir = await project();
    await part(dir, PART, ['done', 'in-progress']);
    const h = await hook(dir, 'stop', { hook_event_name: 'Stop', stop_hook_active: false });
    expect(h.exitCode).toBe(0);
    expect(h.json?.decision).toBe('block');
    expect(String(h.json?.reason)).toContain(PART);
    expect(String(h.json?.reason)).toContain('C2 step');
  });

  it('AC3: stop_hook_active true → no block (never loops)', async () => {
    const dir = await project();
    await part(dir, PART, ['in-progress']);
    const h = await hook(dir, 'stop', { stop_hook_active: true });
    expect(h.exitCode).toBe(0);
    expect(h.stdout).toBe('');
  });

  it('AC3: background tasks running → no block', async () => {
    const dir = await project();
    await part(dir, PART, ['in-progress']);
    const h = await hook(dir, 'stop', { stop_hook_active: false, background_tasks: [{ id: 'b1' }] });
    expect(h.exitCode).toBe(0);
    expect(h.stdout).toBe('');
  });

  it('AC3: no specs folder, or a closed part (every step done) → no block', async () => {
    const dir = await project();
    expect((await hook(dir, 'stop', { stop_hook_active: false })).stdout, 'no specs').toBe('');
    await part(dir, PART, ['done', 'done'], 'done');
    const h = await hook(dir, 'stop', { stop_hook_active: false });
    expect(h.exitCode).toBe(0);
    expect(h.stdout, 'closed part').toBe('');
  });

  it('AC3: open parts whose steps are done / blocked / paused / waiting → no block', async () => {
    for (const state of ['done', 'blocked', 'paused', 'waiting']) {
      const dir = await project();
      await part(dir, PART, [state]);
      const h = await hook(dir, 'stop', { stop_hook_active: false });
      expect(h.exitCode, state).toBe(0);
      expect(h.stdout, state).toBe('');
    }
  });
});

describe.skipIf(!HAS_VIBE)('AC4: prompt reminder', () => {
  it('AC4: no open part → no output', async () => {
    const dir = await project();
    const h = await hook(dir, 'prompt', { prompt: 'hello' });
    expect(h.exitCode).toBe(0);
    expect(h.stdout).toBe('');
  });

  it('AC4: an in-progress part → additionalContext lists it and says how to treat the message', async () => {
    const dir = await project();
    await part(dir, PART, ['done', 'in-progress']);
    const h = await hook(dir, 'prompt', { prompt: 'wait' });
    expect(h.exitCode).toBe(0);
    expect(specific(h).hookEventName).toBe('UserPromptSubmit');
    const ctx = String(specific(h).additionalContext);
    expect(ctx).toContain(PART);
    expect(ctx).toContain('in-progress');
    expect(ctx).toMatch(/paused/);
    expect(ctx).toContain('## Follow-ups');
    expect(ctx).toMatch(/question/i);
  });

  it.each([['waiting'], ['blocked'], ['paused']])('AC4: a part with the step %s is listed too', async (state) => {
    const dir = await project();
    await part(dir, PART, [state]);
    const h = await hook(dir, 'prompt', { prompt: 'ok' });
    const ctx = String(specific(h).additionalContext);
    expect(ctx).toContain(PART);
    expect(ctx).toContain(state);
  });

  it('AC4: two open parts are both listed', async () => {
    const dir = await project();
    await part(dir, PART, ['in-progress']);
    await part(dir, '2026-12-10-other', ['waiting']);
    const ctx = String(specific(await hook(dir, 'prompt', { prompt: 'x' })).additionalContext);
    expect(ctx).toContain(PART);
    expect(ctx).toContain('2026-12-10-other');
  });
});

const editInput = (file: string, agent?: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  hook_event_name: 'PreToolUse',
  tool_name: 'Edit',
  tool_input: { file_path: file },
  ...(agent === undefined ? {} : { agent_type: agent }),
  ...extra,
});

describe.skipIf(!HAS_VIBE)('AC5: edit guard', () => {
  const denied = async (rel: string, agent?: string): Promise<Hook> => hook(await project(), 'edit', editInput(rel, agent));

  it('AC5: main editing src code (absolute path) → deny with a one-line reason that names the role', async () => {
    const dir = await project();
    const h = await hook(dir, 'edit', editInput(path.join(dir, 'src', 'a.ts')));
    expect(h.exitCode).toBe(0);
    expect(specific(h).hookEventName).toBe('PreToolUse');
    expect(specific(h).permissionDecision).toBe('deny');
    const reason = String(specific(h).permissionDecisionReason);
    expect(reason).not.toContain('\n');
    expect(reason.length).toBeGreaterThan(10);
    expect(reason.toLowerCase()).toContain('main');
  });

  it('AC5: main may not edit non-md files outside .maestrokit (relative, / and \\)', async () => {
    for (const rel of ['src/a.ts', 'package.json', 'lib/a.dart', 'src\\a.ts']) {
      expect(specific(await denied(rel)).permissionDecision, rel).toBe('deny');
    }
  });

  it('AC5: main may edit *.md and anything under .maestrokit/', async () => {
    for (const rel of ['README.md', 'docs/guide.md', '.maestrokit/notes/index.md', '.maestrokit/plan.txt', '.maestrokit/specs/x/spec.md']) {
      const h = await denied(rel);
      expect(h.exitCode, rel).toBe(0);
      expect(h.stdout, rel).toBe('');
    }
  });

  it('AC5: mk-developer may not edit test files (every pattern, / and \\)', async () => {
    const files = ['src/a.test.ts', 'src/a.spec.js', 'lib/b_test.dart', 'src/__tests__/a.ts', 'src/__mocks__/a.ts', 'test/dart/x.ts', 'tests/a.ts', 'integration_test/app.dart', 'fixtures/data.json', 'test\\unit\\a.ts'];
    for (const rel of files) {
      const h = await denied(rel, 'mk-developer');
      expect(specific(h).permissionDecision, rel).toBe('deny');
      expect(String(specific(h).permissionDecisionReason), rel).toMatch(/developer/i);
    }
  });

  it('AC5: mk-developer may edit src code', async () => {
    const dir = await project();
    const h = await hook(dir, 'edit', editInput(path.join(dir, 'src', 'a.ts'), 'mk-developer'));
    expect(h.exitCode).toBe(0);
    expect(h.stdout).toBe('');
  });

  it('AC5: mk-tester may edit only test files and .maestrokit/specs/**', async () => {
    for (const rel of ['src/a.test.ts', 'test/helpers/x.ts', 'fixtures/a.json', '.maestrokit/specs/p/test-report.md', 'integration_test\\a_test.dart']) {
      const h = await denied(rel, 'mk-tester');
      expect(h.stdout, `allow ${rel}`).toBe('');
    }
    for (const rel of ['src/a.ts', 'README.md', '.maestrokit/notes/index.md']) {
      const h = await denied(rel, 'mk-tester');
      expect(specific(h).permissionDecision, `deny ${rel}`).toBe('deny');
      expect(String(specific(h).permissionDecisionReason), rel).toMatch(/tester/i);
    }
  });

  it('AC5: unknown agent type, path outside the project, bad input → allow, no output', async () => {
    const outside = path.join(path.parse(process.cwd()).root, 'elsewhere', 'a.ts');
    const cases: [string, unknown][] = [
      ['unknown agent type', editInput('src/a.ts', 'something-else')],
      ['path outside the project', editInput(outside)],
      ['relative path that climbs out', editInput('../a.ts')],
      ['no tool_input', { hook_event_name: 'PreToolUse', tool_name: 'Edit' }],
      ['non-string file_path', { tool_name: 'Edit', tool_input: { file_path: 42 } }],
    ];
    for (const [name, input] of cases) {
      const h = await hook(await project(), 'edit', input);
      expect(h.exitCode, name).toBe(0);
      expect(h.stdout, name).toBe('');
    }
  });
});

describe.skipIf(!HAS_VIBE)('AC6: a hook never breaks the session', () => {
  const MODES = ['stop', 'prompt', 'edit'];

  it('AC6: garbage or empty stdin, every mode → exit 0, no output', async () => {
    for (const mode of MODES) {
      for (const raw of ['{not json', '']) {
        const h = await hook(await project(), mode, raw);
        expect(h.exitCode, `${mode} ${raw}`).toBe(0);
        expect(h.stdout, `${mode} ${raw}`).toBe('');
      }
    }
  });

  it('AC6: JSON that is not an object (array, number, null) → exit 0, no output', async () => {
    for (const mode of MODES) {
      for (const raw of ['[1,2]', '7', 'null']) {
        const h = await hook(await project(), mode, raw);
        expect(h.exitCode, `${mode} ${raw}`).toBe(0);
        expect(h.stdout, `${mode} ${raw}`).toBe('');
      }
    }
  });

  it('AC6: an unreadable status.md (a folder) → exit 0, no output, in stop and prompt', async () => {
    for (const mode of ['stop', 'prompt']) {
      const dir = await project();
      await mkdir(path.join(dir, '.maestrokit', 'specs', PART, 'status.md'), { recursive: true });
      const h = await hook(dir, mode, { stop_hook_active: false });
      expect(h.exitCode, mode).toBe(0);
      expect(h.stdout, mode).toBe('');
    }
  });

  it('AC6: the script has no dependencies: only node: imports, no child processes', async () => {
    const src = await readFile(SCRIPT, 'utf8');
    const from = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    expect(from.length).toBeGreaterThan(0);
    for (const f of from) expect(f, f).toMatch(/^node:/);
    expect(src).not.toMatch(/execSync|spawn|child_process|\bexec\(/);
  });
});
