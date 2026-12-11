import { readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { exists, listTree, removeDir } from '../helpers/temp.js';
import {
  AGENTS_CLOSE, AGENTS_OPEN, CODEX_AGENTS, codexProject, GUARD_REL, hookCommands, HOOKS_REL, INIT_CODEX, isOurs, ourHooks,
  parseAgentToml, pythonToml, readHooks, readNorm, type CodexProject,
} from './codex-helpers.js';
import { HAS_VIBE, runDev, VIBE_ROOT } from './helpers.js';
import { PART } from './flow-tools-helpers.js';

// `maestrokit-vibe init --agent codex` (AC1-AC4, AC6), through the built vibe binary on temp git repos.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
const project = (files?: Record<string, string>): Promise<CodexProject> => codexProject(cleanup, files);
const agentToml = (p: CodexProject, name: string): string => p.abs(`.codex/agents/${name}.toml`);

const USER_HOOK = { type: 'command', command: 'node scripts/my-own-hook.mjs' };
const SEEDED_HOOKS = {
  hooks: {
    Stop: [{ hooks: [USER_HOOK] }],
    PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node scripts/after-bash.mjs' }] }],
  },
  other: { keep: true },
};
const seedHooks = (): Record<string, string> => ({ [HOOKS_REL]: `${JSON.stringify(SEEDED_HOOKS, null, 2)}\n` });

describe.skipIf(!HAS_VIBE)('AC1: vibe init --agent codex writes the Codex set', () => {
  it('AC1: writes AGENTS.md, both agent TOMLs, mk-rules, the step skills, the guard, hooks.json and the rules file', async () => {
    const p = await project();
    const r = await p.run(INIT_CODEX);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const rel of [
      'AGENTS.md', '.codex/agents/mk-developer.toml', '.codex/agents/mk-tester.toml', '.maestrokit/steps/mk-rules.md',
      '.maestrokit/steps/mk-assist/SKILL.md', '.maestrokit/steps/mk-implement/SKILL.md', '.maestrokit/steps/mk-test/SKILL.md',
      GUARD_REL, HOOKS_REL, '.codex/rules/maestrokit.rules', '.maestrokit/install.json',
    ]) expect(await exists(p.abs(rel)), rel).toBe(true);
  });

  it('AC1: no .claude folder is created', async () => {
    const p = await project();
    const r = await p.run(INIT_CODEX);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await exists(p.abs(HOOKS_REL))).toBe(true);
    expect(await exists(p.abs('.claude'))).toBe(false);
  });

  it('AC1: AGENTS.md block = assistant rule + mk-ask + a Codex note (rules file, agent names, /hooks)', async () => {
    const p = await project();
    await p.run(INIT_CODEX);
    const text = await readNorm(p.abs('AGENTS.md'));
    expect(text.split(AGENTS_OPEN)).toHaveLength(2);
    expect(text.split(AGENTS_CLOSE)).toHaveLength(2);
    const block = text.slice(text.indexOf(AGENTS_OPEN), text.indexOf(AGENTS_CLOSE));
    const assistant = await readNorm(path.join(VIBE_ROOT, 'rules', 'mk-assistant.md'));
    const ask = await readNorm(path.join(VIBE_ROOT, 'rules', 'mk-ask.md'));
    expect(block).toContain('You are the assistant');
    expect(block).toContain(assistant.split('\n').find((l) => l.startsWith('- Every request')) as string);
    expect(block).toContain('Check, do not guess');
    expect(ask).toContain('Check, do not guess');
    expect(block).toContain('.maestrokit/steps/mk-rules.md');
    expect(block).toContain('mk-developer');
    expect(block).toContain('mk-tester');
    expect(block).toContain('/hooks');
  });

  it('AC1: each agent TOML has name, description and developer_instructions (the body for Codex paths), and no model', async () => {
    const p = await project();
    await p.run(INIT_CODEX);
    for (const name of CODEX_AGENTS) {
      const kind = name === 'mk-developer' ? 'developer' : 'tester';
      const toml = parseAgentToml(await readFile(agentToml(p, name), 'utf8'));
      expect(Object.keys(toml).sort(), name).toEqual(['description', 'developer_instructions', 'name']);
      expect(toml.name).toBe(name);
      expect((toml.description ?? '').length).toBeGreaterThan(20);
      const body = toml.developer_instructions ?? '';
      const source = await readNorm(path.join(VIBE_ROOT, 'agents', kind, `${name}.md`));
      expect(body).toContain(source.split('\n').find((l) => l.startsWith('You are')) as string);
      expect(body).toContain(`.maestrokit/steps/${kind === 'developer' ? 'mk-implement' : 'mk-test'}/SKILL.md`);
      expect(body).not.toContain('.claude/');
      expect(body).not.toMatch(/^---\s*$/m);
    }
  });

  it('AC1: the agent TOMLs are valid TOML for a reference parser (python tomllib), with the same strings', async () => {
    const p = await project();
    await p.run(INIT_CODEX);
    for (const name of CODEX_AGENTS) {
      const file = agentToml(p, name);
      const ref = await pythonToml(file);
      if (ref === null) return; // no python3 / tomllib here: the strict reader in the other case still checks the file
      expect(ref, name).toEqual(parseAgentToml(await readFile(file, 'utf8')));
    }
  });

  it('AC1: the install record lists the TOMLs and the guard, and names codex', async () => {
    const p = await project();
    await p.run(INIT_CODEX);
    const record = JSON.parse(await readFile(p.abs('.maestrokit/install.json'), 'utf8')) as { agents?: string[]; files: { path: string }[] };
    expect(record.agents).toContain('codex');
    const paths = record.files.map((f) => f.path);
    for (const rel of ['.codex/agents/mk-developer.toml', '.codex/agents/mk-tester.toml', GUARD_REL]) expect(paths, rel).toContain(rel);
  });

  it('AC1: hooks.json has exactly a Stop and a UserPromptSubmit entry running the guard, no PreToolUse; the rules file allows npx maestrokit-vibe', async () => {
    const p = await project();
    await p.run(INIT_CODEX);
    const h = await readHooks(p.abs(HOOKS_REL));
    expect(Object.keys(h.hooks ?? {}).sort()).toEqual(['Stop', 'UserPromptSubmit']);
    expect(ourHooks(h)).toHaveLength(2);
    expect(hookCommands(h, 'Stop').filter(isOurs)[0]?.command).toMatch(/flow-guard\.mjs"? stop$/);
    expect(hookCommands(h, 'UserPromptSubmit').filter(isOurs)[0]?.command).toMatch(/flow-guard\.mjs"? prompt$/);
    expect(await readNorm(p.abs('.codex/rules/maestrokit.rules'))).toContain('npx');
  });
});

describe.skipIf(!HAS_VIBE)('AC2: the hook commands', () => {
  it('AC2: POSIX command resolves the guard from the git root; commandWindows runs it from the cwd', async () => {
    const p = await project();
    await p.run(INIT_CODEX);
    const h = await readHooks(p.abs(HOOKS_REL));
    for (const [event, mode] of [['Stop', 'stop'], ['UserPromptSubmit', 'prompt']] as const) {
      const entry = hookCommands(h, event).filter(isOurs);
      expect(entry, event).toHaveLength(1);
      expect(entry[0]?.type).toBe('command');
      expect(entry[0]?.command).toBe(`node "$(git rev-parse --show-toplevel)/.maestrokit/hooks/flow-guard.mjs" ${mode}`);
      expect(entry[0]?.commandWindows).toBe(`node .maestrokit/hooks/flow-guard.mjs ${mode}`);
    }
  });

  it.skipIf(process.platform === 'win32')('AC2: the POSIX Stop command, run from a sub-folder with Codex input, blocks while a step is in-progress', async () => {
    const p = await project({ 'src/deep/keep.txt': 'x\n' });
    await p.run(INIT_CODEX);
    const folder = p.abs(`.maestrokit/specs/${PART}`);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'status.md'), `# demo\n\n| Step | Who | State |\n|---|---|---|\n| C1 tests | tester | in-progress |\n| C5 close | main | todo |\n`);
    const cmd = hookCommands(await readHooks(p.abs(HOOKS_REL)), 'Stop').find(isOurs)?.command ?? 'false';
    const sub = p.abs('src/deep');
    const env = { ...process.env, ...p.env } as Record<string, string | undefined>;
    delete env.CLAUDE_PROJECT_DIR;
    const r = await execa(cmd, { shell: true, cwd: sub, env, extendEnv: false, input: JSON.stringify({ session_id: 's1', cwd: sub, hook_event_name: 'Stop', stop_hook_active: false }), reject: false, timeout: 15_000 });
    expect(r.exitCode, String(r.stderr)).toBe(0);
    expect(JSON.parse(String(r.stdout))).toMatchObject({ decision: 'block' });
  });
});

describe.skipIf(!HAS_VIBE)('AC3: merge, update and uninstall keep what is not ours', () => {
  it('AC3: init keeps the user hooks and other keys in hooks.json, adds ours once; a second init changes nothing', async () => {
    const p = await project(seedHooks());
    expect((await p.run(INIT_CODEX)).exitCode).toBe(0);
    const h = await readHooks(p.abs(HOOKS_REL));
    expect(hookCommands(h, 'Stop')).toContainEqual(USER_HOOK);
    expect(h.hooks?.PostToolUse).toEqual(SEEDED_HOOKS.hooks.PostToolUse);
    expect(h.other).toEqual({ keep: true });
    expect(ourHooks(h)).toHaveLength(2);
    const first = await readFile(p.abs(HOOKS_REL), 'utf8');
    await p.run(INIT_CODEX);
    expect(await readFile(p.abs(HOOKS_REL), 'utf8')).toBe(first);
  });

  it('AC3: update restores a removed hook entry and a deleted TOML without duplicates, and a second update is a no-op', async () => {
    const p = await project(seedHooks());
    await p.run(INIT_CODEX);
    const h = await readHooks(p.abs(HOOKS_REL));
    delete h.hooks?.UserPromptSubmit;
    await writeFile(p.abs(HOOKS_REL), `${JSON.stringify(h, null, 2)}\n`);
    await rm(agentToml(p, 'mk-tester'));
    const r = await p.run(['update']);
    expect(r.exitCode, r.stderr).toBe(0);
    const after = await readHooks(p.abs(HOOKS_REL));
    expect(ourHooks(after)).toHaveLength(2);
    expect(hookCommands(after, 'Stop')).toContainEqual(USER_HOOK);
    expect(await exists(agentToml(p, 'mk-tester'))).toBe(true);
    const snap = await readFile(p.abs(HOOKS_REL), 'utf8');
    await p.run(['update']);
    expect(await readFile(p.abs(HOOKS_REL), 'utf8')).toBe(snap);
  });

  it('AC3: uninstall removes only our hook entries and the guard; the user hooks and other keys stay', async () => {
    const p = await project(seedHooks());
    await p.run(INIT_CODEX);
    const r = await p.run(['uninstall', '--yes']);
    expect(r.exitCode, r.stderr).toBe(0);
    const h = await readHooks(p.abs(HOOKS_REL));
    expect(ourHooks(h)).toHaveLength(0);
    expect(hookCommands(h, 'Stop')).toContainEqual(USER_HOOK);
    expect(h.hooks?.PostToolUse).toEqual(SEEDED_HOOKS.hooks.PostToolUse);
    expect(h.other).toEqual({ keep: true });
    expect(await exists(p.abs(GUARD_REL))).toBe(false);
  });

  it('AC3: uninstall deletes hooks.json and AGENTS.md that init created, the TOMLs, and leaves no maestrokit file behind', async () => {
    const p = await project();
    const before = await listTree(p.dir, { skip: (rel) => rel === '.git' || rel.startsWith('.git/') });
    await p.run(INIT_CODEX);
    const r = await p.run(['uninstall', '--yes']);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const rel of [HOOKS_REL, 'AGENTS.md', '.codex/agents/mk-developer.toml', '.codex/agents/mk-tester.toml']) expect(await exists(p.abs(rel)), rel).toBe(false);
    expect(await listTree(p.dir, { skip: (rel) => rel === '.git' || rel.startsWith('.git/') })).toEqual(before);
  });

  it('AC3: a pre-existing AGENTS.md keeps its text through init, a second init (one block) and uninstall', async () => {
    const own = '# My project\n\nAlways use tabs.\n';
    const p = await project({ 'AGENTS.md': own });
    await p.run(INIT_CODEX);
    await p.run(INIT_CODEX);
    const text = await readNorm(p.abs('AGENTS.md'));
    expect(text).toContain('Always use tabs.');
    expect(text.split(AGENTS_OPEN)).toHaveLength(2);
    await p.run(['uninstall', '--yes']);
    const left = await readNorm(p.abs('AGENTS.md'));
    expect(left.trim()).toBe(own.trim());
  });

  it('AC3: a user agent file in .codex/agents stays after uninstall', async () => {
    const mine = 'name = "mine"\ndescription = "my own agent"\ndeveloper_instructions = "hi"\n';
    const p = await project({ '.codex/agents/mine.toml': mine });
    await p.run(INIT_CODEX);
    expect(await exists(agentToml(p, 'mk-developer'))).toBe(true);
    await p.run(['uninstall', '--yes']);
    expect(await readFile(p.abs('.codex/agents/mine.toml'), 'utf8')).toBe(mine);
    expect(await exists(agentToml(p, 'mk-developer'))).toBe(false);
  });

  it('AC3: a hooks.json that existed before init stays after uninstall, without our entries', async () => {
    const p = await project(seedHooks());
    await p.run(INIT_CODEX);
    expect(ourHooks(await readHooks(p.abs(HOOKS_REL)))).toHaveLength(2);
    await p.run(['uninstall', '--yes']);
    expect(await exists(p.abs(HOOKS_REL))).toBe(true);
    expect(ourHooks(await readHooks(p.abs(HOOKS_REL)))).toHaveLength(0);
  });
});

describe.skipIf(!HAS_VIBE)('AC4: the init output', () => {
  it('AC4: names Codex as experimental and asks to trust the two hooks in /hooks (one line)', async () => {
    const p = await project();
    const r = await p.run(INIT_CODEX);
    expect(r.stdout).toMatch(/codex[^\n]*experimental|experimental[^\n]*codex/i);
    const hooksLines = r.stdout.split('\n').filter((l) => l.includes('/hooks'));
    expect(hooksLines).toHaveLength(1);
    expect(hooksLines[0]).toMatch(/trust/i);
    expect(hooksLines[0]).toMatch(/two|2/);
  });

  it('AC4: a Claude-only init does not mention /hooks or experimental', async () => {
    const p = await project();
    const r = await p.run(['init', '--learn', 'skip']);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).not.toContain('/hooks');
    expect(r.stdout).not.toMatch(/experimental/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC6: the other agent choices and the dev edition', () => {
  const treeOf = async (p: CodexProject): Promise<Record<string, string>> => {
    const out: Record<string, string> = {};
    for (const rel of await listTree(p.dir, { skip: (r) => r === '.git' || r.startsWith('.git/') || r === '.maestrokit/install.json' })) {
      out[rel] = (await readFile(p.abs(rel), 'utf8').catch(() => '')).replace(/\r\n/g, '\n');
    }
    return out;
  };

  it('AC6: --agent claude installs exactly what no flag does (non-TTY default)', async () => {
    const a = await project();
    const b = await project();
    expect((await a.run(['init', '--learn', 'skip'])).exitCode).toBe(0);
    const r = await b.run(['init', '--agent', 'claude', '--learn', 'skip']);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(await treeOf(b)).toEqual(await treeOf(a));
    expect(await exists(a.abs('.codex'))).toBe(false);
    expect(await exists(a.abs('AGENTS.md'))).toBe(false);
    expect(await exists(a.abs('.claude/agents/mk-tester.md'))).toBe(true);
  });

  it('AC6: --agent claude,codex installs both sets with one guard script', async () => {
    const p = await project();
    const r = await p.run(['init', '--agent', 'claude,codex', '--learn', 'skip']);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const rel of ['.claude/agents/mk-tester.md', '.claude/agents/mk-developer.md', '.claude/settings.local.json', '.claude/rules/mk-assistant.md', '.codex/agents/mk-tester.toml', HOOKS_REL, 'AGENTS.md', GUARD_REL]) {
      expect(await exists(p.abs(rel)), rel).toBe(true);
    }
    const record = JSON.parse(await readFile(p.abs('.maestrokit/install.json'), 'utf8')) as { agents?: string[]; files: { path: string }[] };
    expect([...(record.agents ?? [])].sort()).toEqual(['claude', 'codex']);
    expect(record.files.filter((f) => f.path === GUARD_REL)).toHaveLength(1);
  });

  it('AC6: vibe still refuses an agent it does not support (antigravity) and writes nothing', async () => {
    const p = await project();
    const r = await p.run(['init', '--agent', 'antigravity', '--learn', 'skip']);
    expect(r.exitCode).not.toBe(0);
    expect(await exists(p.abs('.maestrokit'))).toBe(false);
    expect(await exists(p.abs('AGENTS.md'))).toBe(false);
  });

  it('AC6: the dev edition `init --agent codex` still installs exactly its file list, with no vibe-only file', async () => {
    const p = await project();
    const skip = (r: string): boolean => r === '.git' || r.startsWith('.git/');
    const before = new Set(await listTree(p.dir, { skip }));
    const r = await runDev(['init', '--agent', 'codex', '--learn', 'skip'], p.dir, p.env);
    expect(r.exitCode, r.stderr).toBe(0);
    const added = (await listTree(p.dir, { skip })).filter((f) => !before.has(f));
    const skills = ['mk-doc', 'mk-feat-fast', 'mk-feat', 'mk-fix-fast', 'mk-fix', 'mk-learn-deep', 'mk-learn-shallow'];
    const expected = [
      'AGENTS.md', '.codex/rules/maestrokit.rules', '.maestrokit/config.yml', '.maestrokit/install.json',
      ...skills.flatMap((s) => [`.agents/skills/${s}/SKILL.md`, `.agents/skills/${s}/agents/openai.yaml`]),
      ...['mk-clarify', 'mk-debug', 'mk-design-system', 'mk-doc', 'mk-implement', 'mk-knowledge', 'mk-plan', 'mk-stack-skill', 'mk-test'].map((s) => `.maestrokit/steps/${s}/SKILL.md`),
      ...['structure-expo', 'structure-first', 'structure-flutter', 'structure-rn-bare', 'ui-design'].map((s) => `.maestrokit/steps/mk-plan/references/${s}.md`),
      '.maestrokit/steps/mk-doc/references/style.md',
      '.maestrokit/steps/mk-rules.md', '.maestrokit/steps/mk-tester.md',
    ];
    expect([...added].sort()).toEqual([...expected].sort());
    const agentsMd = await readNorm(p.abs('AGENTS.md'));
    expect(agentsMd).not.toContain('You are the assistant');
    expect(agentsMd).not.toContain('mk-developer');
  });
});
