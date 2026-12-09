import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasRootFile, repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

// Edit guard (AC3, AC4): `node .claude/hooks/flow-guard.mjs edit` is a PreToolUse hook; the role comes from `agent_type`
// in its JSON input (absent = the main session). The hook is spawned with JSON on stdin, like Claude Code does.
// Private-repo only: .claude/ and CLAUDE.md are not in the public copy.

const PRIVATE = hasRootFile('CLAUDE.md');
const HOOK = '.claude/hooks/flow-guard.mjs';

type Role = 'main' | 'developer' | 'tester' | 'reviewer';
const ROLES: readonly Role[] = ['main', 'developer', 'tester', 'reviewer'];

/** The deny rules of AC3 as a function of role and repo-relative POSIX path. */
const isCode = (p: string): boolean => /^packages\/[^/]+\/src\//.test(p);
const isTests = (p: string): boolean => /^packages\/[^/]+\/(test|fixtures)\//.test(p);
const isShipped = (p: string): boolean => /^packages\/[^/]+\/(commands|agents|shared|rules|tech)\//.test(p);
const shouldDeny = (role: Role, p: string): boolean => {
  if (role === 'main') return isCode(p) || isTests(p);
  if (role === 'developer') return isTests(p);
  if (role === 'tester') return isCode(p) || isShipped(p);
  return false;
};

const PATHS = [
  'packages/dev/src/cli.ts',
  'packages/core/src/lib/deep/x.ts',
  'packages/dev/test/repo/a.test.ts',
  'packages/dev/test/helpers/h.ts',
  'packages/dev/fixtures/code/a.ts',
  'packages/dev/commands/mk-feat.md',
  'packages/dev/agents/tester/mk-tester.md',
  'packages/dev/shared/mk-plan/SKILL.md',
  'packages/dev/rules/mk-rules.md',
  'packages/dev/tech/languages/ts/SKILL.md',
  'packages/dev/package.json',
  'packages/dev/README.md',
  'packages/dev/srcs/x.ts', // prefix look-alikes
  'packages/dev/tests/x.ts',
  'docs/dev/specs/2026-01-01-a/test-report.md',
  'docs/notes/index.md',
  'CLAUDE.md',
  '.claude/hooks/flow-guard.mjs',
  'scripts/sync-public.mjs',
  'src/x.ts',
  'docs/dev/packages/dev/src/x.ts', // the folder names deeper in the tree are not the package folders
];

describe.skipIf(!PRIVATE)('edit guard — flow-guard.mjs edit (AC3)', () => {
  let project = '';
  beforeAll(async () => {
    project = await makeTempDir('mk-guard-');
  });
  afterAll(async () => {
    if (project !== '') await removeDir(project);
  });

  const call = async (input: unknown, o: { mode?: string } = {}) => {
    const stdin = typeof input === 'string' ? input : JSON.stringify(input);
    const r = await execa(process.execPath, [repoPath(HOOK), o.mode ?? 'edit'], {
      input: stdin,
      env: { CLAUDE_PROJECT_DIR: project },
      cwd: project,
      reject: false,
    });
    return { code: r.exitCode, out: r.stdout, err: r.stderr };
  };
  const payload = (role: Role, toolInput: Record<string, unknown>, tool = 'Edit') => ({
    cwd: project,
    hook_event_name: 'PreToolUse',
    tool_name: tool,
    tool_input: toolInput,
    ...(role === 'main' ? {} : { agent_id: `agent-${role}`, agent_type: role }),
  });
  const abs = (rel: string): string => path.join(project, ...rel.split('/'));

  const expectDeny = (r: { code: number | undefined; out: string }): string => {
    expect(r.code).toBe(0);
    const j = JSON.parse(r.out) as {
      hookSpecificOutput?: { hookEventName?: string; permissionDecision?: string; permissionDecisionReason?: string };
    };
    expect(j.hookSpecificOutput?.hookEventName).toBe('PreToolUse');
    expect(j.hookSpecificOutput?.permissionDecision).toBe('deny');
    const reason = j.hookSpecificOutput?.permissionDecisionReason ?? '';
    expect(reason).not.toBe('');
    expect(reason).not.toContain('\n'); // one line
    return reason;
  };
  const expectAllow = (r: { code: number | undefined; out: string }): void => {
    expect(r.code).toBe(0);
    expect(r.out).toBe('');
  };

  const matrix = ROLES.flatMap((role) => PATHS.map((p) => [role, p, shouldDeny(role, p)] as const));
  it.each(matrix)('AC3: %s editing %s → deny=%s (absolute file_path)', async (role, rel, deny) => {
    const r = await call(payload(role, { file_path: abs(rel) }));
    if (deny) expectDeny(r);
    else expectAllow(r);
  });

  it.each([
    ['main', 'packages/dev/src/x.ts'],
    ['developer', 'packages/dev/test/x.test.ts'],
    ['tester', 'packages/dev/src/x.ts'],
    ['tester', 'packages/dev/commands/mk-feat.md'],
  ] as const)('AC3: %s relative path forms of %s are normalised (./, .., Windows separators)', async (role, rel) => {
    const [pkg, name, ...rest] = rel.split('/');
    const forms = [
      rel,
      `./${rel}`,
      `${pkg}/${name}/../${name}/${rest.join('/')}`,
      rel.split('/').join('\\'),
      `.\\${rel.split('/').join('\\')}`,
      `${project}\\${rel.split('/').join('\\')}`,
    ];
    for (const form of forms) expectDeny(await call(payload(role, { file_path: form })));
  });

  it('AC3: NotebookEdit uses `notebook_path`; the rules are the same', async () => {
    expectDeny(await call(payload('main', { notebook_path: abs('packages/dev/src/n.ipynb') }, 'NotebookEdit')));
    expectDeny(await call(payload('developer', { notebook_path: 'packages/dev/test/n.ipynb' }, 'NotebookEdit')));
    expectAllow(await call(payload('developer', { notebook_path: 'packages/dev/src/n.ipynb' }, 'NotebookEdit')));
    expectAllow(await call(payload('main', { notebook_path: 'docs/n.ipynb' }, 'NotebookEdit')));
    for (const tool of ['Write', 'MultiEdit']) {
      expectDeny(await call(payload('main', { file_path: 'packages/dev/fixtures/f.txt' }, tool)));
    }
  });

  it.each([
    ['main', /main agent never edits/i],
    ['developer', /developer never edits/i],
    ['tester', /tester never edits/i],
  ] as const)('AC3: the %s deny reason names the role rule in one line', async (role, pattern) => {
    const rel =
      role === 'developer'
        ? 'packages/dev/test/a.test.ts'
        : role === 'tester'
          ? 'packages/dev/src/a.ts'
          : 'packages/dev/src/a.ts';
    const reason = expectDeny(await call(payload(role, { file_path: rel })));
    expect(reason).toMatch(pattern);
    expect(reason).toContain('packages/*/');
  });

  it('AC3: a path outside the project is allowed (never blocked by accident)', async () => {
    const outside = path.join(path.dirname(project), 'elsewhere', 'packages', 'dev', 'src', 'x.ts');
    expectAllow(await call(payload('main', { file_path: outside })));
    expectAllow(await call(payload('main', { file_path: '../elsewhere/packages/dev/src/x.ts' })));
  });

  it.each([
    ['empty stdin', ''],
    ['not JSON', '{not json'],
    ['truncated JSON', '{"tool_input":{"file_path":"packages/dev/src/'],
    ['JSON array', '[]'],
    ['JSON null', 'null'],
    ['no tool_input', '{"agent_type":"tester"}'],
    ['tool_input null', '{"tool_input":null}'],
    ['no path', '{"tool_input":{"content":"x"}}'],
    ['path is not a string', '{"tool_input":{"file_path":42}}'],
    ['empty path', '{"tool_input":{"file_path":""}}'],
    ['agent_type is not a string', '{"agent_type":7,"tool_input":{"file_path":"packages/dev/test/a.ts"}}'],
  ])('AC3: %s → allow silently (exit 0, no output)', async (_name, raw) => {
    const r = await call(raw);
    expectAllow(r);
    expect(r.err).toBe('');
  });

  it('AC3: an unknown agent type (other agents) is allowed on every guarded path', async () => {
    for (const rel of ['packages/dev/src/a.ts', 'packages/dev/test/a.ts', 'packages/dev/commands/a.md']) {
      expectAllow(await call({ ...payload('reviewer', { file_path: rel }), agent_type: 'Explore' }));
    }
  });
});

describe.skipIf(!PRIVATE)('edit guard — settings and the existing modes (AC4)', () => {
  let project = '';
  beforeAll(async () => {
    project = await makeTempDir('mk-guard-modes-');
  });
  afterAll(async () => {
    if (project !== '') await removeDir(project);
  });

  interface HookEntry {
    matcher?: string;
    hooks?: { type?: string; command?: string }[];
  }
  const settings = async (): Promise<{ hooks?: Record<string, HookEntry[]> }> =>
    JSON.parse(await readFile(repoPath('.claude/settings.json'), 'utf8')) as { hooks?: Record<string, HookEntry[]> };
  const commands = (entries: HookEntry[] | undefined): string[] =>
    (entries ?? []).flatMap((e) => (e.hooks ?? []).map((h) => h.command ?? ''));

  it('AC4: settings.json registers the PreToolUse edit hook with the Edit|Write|MultiEdit|NotebookEdit matcher', async () => {
    const pre = (await settings()).hooks?.PreToolUse ?? [];
    const entry = pre.find((e) => (e.hooks ?? []).some((h) => h.command === 'node .claude/hooks/flow-guard.mjs edit'));
    expect(entry, 'PreToolUse entry running `flow-guard.mjs edit`').toBeDefined();
    expect(entry?.matcher).toBe('Edit|Write|MultiEdit|NotebookEdit');
    expect(entry?.hooks?.every((h) => h.type === 'command')).toBe(true);
  });

  it('AC4: the Stop and UserPromptSubmit hooks stay registered next to it', async () => {
    const hooks = (await settings()).hooks ?? {};
    expect(commands(hooks.Stop)).toEqual(['node .claude/hooks/flow-guard.mjs stop']);
    expect(commands(hooks.UserPromptSubmit)).toEqual(['node .claude/hooks/flow-guard.mjs prompt']);
  });

  const spawn = (mode: string, input: unknown) =>
    execa(process.execPath, [repoPath(HOOK), mode], {
      input: JSON.stringify(input),
      env: { CLAUDE_PROJECT_DIR: project },
      cwd: project,
      reject: false,
    });

  it('AC4: stop mode still blocks while a step is in-progress and lets the turn end otherwise', async () => {
    const specDir = path.join(project, 'docs', 'dev', 'specs', '2026-01-01-demo');
    await mkdir(specDir, { recursive: true });
    await writeFile(path.join(specDir, 'status.md'), '| Step | State |\n|---|---|\n| C2 code | in-progress |\n');
    const blocked = await spawn('stop', { cwd: project });
    expect(blocked.exitCode).toBe(0);
    expect((JSON.parse(blocked.stdout) as { decision?: string }).decision).toBe('block');
    expect((await spawn('stop', { cwd: project, stop_hook_active: true })).stdout).toBe('');
    await writeFile(path.join(specDir, 'status.md'), '| Step | State |\n|---|---|\n| C2 code | done |\n');
    expect((await spawn('stop', { cwd: project })).stdout).toBe('');
    await rm(path.join(project, 'docs'), { recursive: true, force: true });
  });

  it('AC4: prompt mode still adds the reminder, and a guarded edit input does not change it', async () => {
    const r = await spawn('prompt', { cwd: project });
    const j = JSON.parse(r.stdout) as { hookSpecificOutput?: { hookEventName?: string; additionalContext?: string } };
    expect(j.hookSpecificOutput?.hookEventName).toBe('UserPromptSubmit');
    expect(j.hookSpecificOutput?.additionalContext).toContain('lookup.mjs');
    // stop and prompt ignore tool input: the edit rules apply to the `edit` mode only
    const ignored = await spawn('stop', { cwd: project, tool_input: { file_path: 'packages/dev/src/x.ts' } });
    expect(ignored.stdout).toBe('');
  });
});
