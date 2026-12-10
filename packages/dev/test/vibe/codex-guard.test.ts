import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';
import { HAS_VIBE } from './helpers.js';

// AC5: flow-guard.mjs with Codex-shaped input (session_id, cwd, hook_event_name, stop_hook_active, tool_input.command),
// run as the installed copy `<root>/.maestrokit/hooks/flow-guard.mjs`, with CLAUDE_PROJECT_DIR unset like in Codex.
const SOURCE = repoPath('packages/vibe/hooks/flow-guard.mjs');
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

/** A project root with the guard installed where init puts it, a sub-folder `src/deep`, and one part with `state` at C1. */
async function root(state: string | null): Promise<{ root: string; sub: string; script: string }> {
  const dir = await makeTempDir('mk-codex-guard-');
  cleanup.push(dir);
  const script = path.join(dir, '.maestrokit', 'hooks', 'flow-guard.mjs');
  await mkdir(path.dirname(script), { recursive: true });
  await copyFile(SOURCE, script);
  const sub = path.join(dir, 'src', 'deep');
  await mkdir(sub, { recursive: true });
  if (state !== null) {
    const folder = path.join(dir, '.maestrokit', 'specs', '2026-12-10-demo');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'status.md'), `# demo\n\n| Step | Who | State |\n|---|---|---|\n| C1 tests | tester | ${state} |\n| C5 close | main | todo |\n`);
  }
  return { root: dir, sub, script };
}

async function guard(script: string, mode: string, cwd: string, input: Record<string, unknown>): Promise<{ exitCode: number | undefined; json: Record<string, unknown> | null; stdout: string }> {
  const env = { ...process.env } as Record<string, string | undefined>;
  delete env.CLAUDE_PROJECT_DIR;
  const r = await execa(process.execPath, [script, mode], { cwd, env, extendEnv: false, input: JSON.stringify({ session_id: 'codex-1', cwd, ...input }), reject: false, timeout: 15_000 });
  const stdout = String(r.stdout ?? '').trim();
  let json: Record<string, unknown> | null;
  try {
    json = stdout === '' ? null : (JSON.parse(stdout) as Record<string, unknown>);
  } catch {
    json = null;
  }
  return { exitCode: r.exitCode, json, stdout };
}

describe.skipIf(!HAS_VIBE)('AC5: flow-guard with Codex input', () => {
  it('AC5: stop with an in-progress step blocks with a reason that names the step', async () => {
    const p = await root('in-progress');
    const r = await guard(p.script, 'stop', p.root, { hook_event_name: 'Stop', stop_hook_active: false });
    expect(r.exitCode).toBe(0);
    expect(r.json?.decision).toBe('block');
    expect(String(r.json?.reason)).toContain('C1 tests');
  });

  it('AC5: stop_hook_active true → no output', async () => {
    const p = await root('in-progress');
    const r = await guard(p.script, 'stop', p.root, { hook_event_name: 'Stop', stop_hook_active: true });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toBe('');
  });

  it('AC5: prompt with an open part → hookSpecificOutput.additionalContext naming the part', async () => {
    const p = await root('in-progress');
    const r = await guard(p.script, 'prompt', p.root, { hook_event_name: 'UserPromptSubmit', prompt: 'stop' });
    const out = r.json?.hookSpecificOutput as { hookEventName?: string; additionalContext?: string } | undefined;
    expect(out?.hookEventName).toBe('UserPromptSubmit');
    expect(out?.additionalContext).toContain('2026-12-10-demo');
  });

  it('AC5: with CLAUDE_PROJECT_DIR unset and cwd a sub-folder, stop still finds the root from the script location', async () => {
    const p = await root('in-progress');
    const r = await guard(p.script, 'stop', p.sub, { hook_event_name: 'Stop', stop_hook_active: false });
    expect(r.json?.decision).toBe('block');
  });

  it('AC5: with cwd a sub-folder, prompt still sees the open part', async () => {
    const p = await root('in-progress');
    const r = await guard(p.script, 'prompt', p.sub, { hook_event_name: 'UserPromptSubmit', prompt: 'hello' });
    const out = r.json?.hookSpecificOutput as { additionalContext?: string } | undefined;
    expect(out?.additionalContext).toContain('2026-12-10-demo');
  });

  it('AC5: stop in a sub-folder with nothing in-progress (waiting) → no output', async () => {
    const p = await root('waiting');
    const r = await guard(p.script, 'stop', p.sub, { hook_event_name: 'Stop', stop_hook_active: false });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toBe('');
  });

  it('AC5: edit with an apply_patch input (tool_input.command) → no output', async () => {
    const p = await root('in-progress');
    const patch = '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-a\n+b\n*** End Patch\n';
    const r = await guard(p.script, 'edit', p.root, { hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: patch } });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toBe('');
  });
});
