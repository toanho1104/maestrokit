import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exists, makeTempDir, removeDir, writeText } from '../helpers/temp.js';
import { codexProject } from './codex-helpers.js';
import { HAS_VIBE, runDev, runVibe } from './helpers.js';
import { flowProject, PART, type FlowProject } from './flow-tools-helpers.js';

// `maestrokit-vibe log` and `minutes`: the clock and the working minutes come from the tool, not from the model.
// Assumed API of the pure module `@maestrokit/core/flow-tools/status-log.js` (see test-report.md):
//   addLogLine: (text, time, step, result) => string · addResumed(text, time): string · addResumedToRun(text, time): string
//   workingMinutes(text): { minutes: number; interrupted: number } | null   (null = no `Started:` line)
interface StatusLog {
  addLogLine: (text: string, time: string, step: string, result: string) => string;
  addResumed: (text: string, time: string) => string;
  addResumedToRun: (text: string, time: string) => string;
  workingMinutes: (text: string) => { minutes: number; interrupted: number } | null;
}
// Loaded at run time so a missing module fails each test (not the typecheck or the whole file) until the feature exists.
const MODULE = '@maestrokit/core/flow-tools/status-log.js';
const load = async (): Promise<StatusLog> => (await import(/* @vite-ignore */ MODULE)) as StatusLog;

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<FlowProject> {
  const p = await flowProject({ install: false });
  cleanup.push(p.root, p.env.HOME ?? '');
  return p;
}

const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/;
const STATUS_REL = (part: string): string => `.maestrokit/specs/${part}/status.md`;

/** A status.md with a Log last, Started + Decisions header lines and an open C5 row. */
const STATUS = [
  '# demo',
  'Base: abc1234',
  'Started: 2026-12-14T10:00:00Z',
  'Decisions at start: D1',
  '',
  '| Step | Who | State |',
  '|---|---|---|',
  '| C5 close | main | todo |',
  '',
  '## Knowledge notes',
  '',
  '## Log',
  '- 2026-12-14T10:10:00Z · C0 · branch',
  '- 2026-12-14T10:20:00Z · C1 · tests',
  '',
].join('\n');

/** One break (10:20 → 11:00), logs go on until 11:30: 90 − 40 = 50 working minutes. */
const WITH_BREAK = [
  '# demo',
  'Base: abc1234',
  'Started: 2026-12-14T10:00:00Z',
  'Resumed: 2026-12-14T11:00:00Z',
  'Decisions at start: D1',
  '',
  '| C5 close | main | todo |',
  '',
  '## Knowledge notes',
  '',
  '## Log',
  '- 2026-12-14T10:10:00Z · C0 · branch',
  '- 2026-12-14T10:20:00Z · C1 · tests',
  '- 2026-12-14T11:00:00Z · resumed · after a break',
  '- 2026-12-14T11:05:00Z · C2 · code',
  '- 2026-12-14T11:30:00Z · C3 · verified',
  '',
].join('\n');

describe('status-log (pure): addLogLine', () => {
  it('AC1: appends `- <time> · <step> · <result>` as the last line under ## Log and keeps every other byte', async () => {
    const { addLogLine } = await load();
    const out = addLogLine(STATUS, '2026-12-14T10:30:05+07:00', 'C2', 'code green');
    expect(out.startsWith(STATUS)).toBe(true);
    expect(out.slice(STATUS.length).replace(/\n+$/, '')).toBe('- 2026-12-14T10:30:05+07:00 · C2 · code green');
  });

  it('AC1: a Log followed by another section gets the line at the end of the Log lines, before the next heading', async () => {
    const { addLogLine } = await load();
    const text = `${STATUS}\n## Follow-ups\n- none\n`;
    const out = addLogLine(text, '2026-12-14T10:30:05Z', 'C2', 'done');
    const ls = out.split('\n');
    const at = ls.indexOf('- 2026-12-14T10:30:05Z · C2 · done');
    expect(at).toBeGreaterThan(ls.indexOf('- 2026-12-14T10:20:00Z · C1 · tests'));
    expect(at).toBeLessThan(ls.indexOf('## Follow-ups'));
    expect(out.replace('- 2026-12-14T10:30:05Z · C2 · done\n', '')).toBe(text);
  });

  it('AC1: a status.md without ## Log gets the heading added once, however many lines follow', async () => {
    const { addLogLine } = await load();
    const bare = '# demo\nStarted: 2026-12-14T10:00:00Z\n\n| C5 close | main | todo |\n';
    const once = addLogLine(bare, '2026-12-14T10:01:00Z', 'C0', 'a');
    const twice = addLogLine(once, '2026-12-14T10:02:00Z', 'C1', 'b');
    expect(once.startsWith(bare)).toBe(true);
    expect(twice.match(/^## Log$/gm)).toHaveLength(1);
    expect(twice).toContain('- 2026-12-14T10:01:00Z · C0 · a');
    expect(twice.indexOf('· C0 · a')).toBeLessThan(twice.indexOf('· C1 · b'));
  });

  it('AC4: CRLF text: every original byte stays, the new line follows the last one', async () => {
    const { addLogLine } = await load();
    const crlf = STATUS.replace(/\n/g, '\r\n');
    const out = addLogLine(crlf, '2026-12-14T10:30:05Z', 'C2', 'ok');
    expect(out.startsWith(crlf)).toBe(true);
    expect(out).toContain('· C2 · ok');
  });
});

describe('status-log (pure): addResumed and addResumedToRun', () => {
  it('AC2: `Resumed: <time>` goes on its own line directly after the Started: line; the log gets `resumed · after a break`; nothing else changes', async () => {
    const { addResumed } = await load();
    const out = addResumed(STATUS, '2026-12-14T11:00:00Z');
    const ls = out.split('\n');
    expect(ls[ls.indexOf('Started: 2026-12-14T10:00:00Z') + 1]).toBe('Resumed: 2026-12-14T11:00:00Z');
    expect(ls.at(-2) ?? ls.at(-1)).toBe('- 2026-12-14T11:00:00Z · resumed · after a break');
    const stripped = out.replace('Resumed: 2026-12-14T11:00:00Z\n', '').replace('- 2026-12-14T11:00:00Z · resumed · after a break\n', '');
    expect(stripped).toBe(STATUS);
  });

  it('AC2: a second resume goes directly after the last Resumed: line, not after Started:', async () => {
    const { addResumed } = await load();
    const out = addResumed(addResumed(STATUS, '2026-12-14T11:00:00Z'), '2026-12-14T12:00:00Z');
    const ls = out.split('\n');
    const i = ls.indexOf('Started: 2026-12-14T10:00:00Z');
    expect(ls.slice(i, i + 3)).toEqual(['Started: 2026-12-14T10:00:00Z', 'Resumed: 2026-12-14T11:00:00Z', 'Resumed: 2026-12-14T12:00:00Z']);
    expect(ls.filter((l) => l.includes('· resumed · after a break'))).toHaveLength(2);
  });

  it('AC2: run.md gets `Resumed: <time>` and loses its Paused: line; every other line stays', async () => {
    const { addResumedToRun } = await load();
    const run = ['# Run', 'Started: 2026-12-14T09:00:00Z', 'Paused: 2026-12-14T10:30:00Z', 'Next: part-b — tests — read: spec.md', '', '| Part | State |', '|---|---|', '| a | done |', ''].join('\n');
    const out = addResumedToRun(run, '2026-12-14T11:00:00Z');
    expect(out).toContain('Resumed: 2026-12-14T11:00:00Z');
    expect(out).not.toMatch(/^Paused:/m);
    const rest = out.split('\n').filter((l) => !l.startsWith('Resumed:'));
    expect(rest).toEqual(run.split('\n').filter((l) => !l.startsWith('Paused:')));
  });

  it('AC2: run.md without a Paused: line still gets the Resumed: line and nothing is lost', async () => {
    const { addResumedToRun } = await load();
    const run = '# Run\nStarted: 2026-12-14T09:00:00Z\nNext: a — b — read: c\n';
    const out = addResumedToRun(run, '2026-12-14T11:00:00Z');
    expect(out).toContain('Resumed: 2026-12-14T11:00:00Z');
    expect(out.split('\n').filter((l) => !l.startsWith('Resumed:'))).toEqual(run.split('\n'));
  });
});

describe('status-log (pure): workingMinutes', () => {
  it('AC3: working time Started → last log line, minus the gap before each Resumed: (10:00 → 11:30 = 90, minus 40 = 50, interrupted 1)', async () => {
    const { workingMinutes } = await load();
    expect(workingMinutes(WITH_BREAK)).toEqual({ minutes: 50, interrupted: 1 });
  });

  it('AC3: no Resumed: line → minutes is the whole span, interrupted 0', async () => {
    const { workingMinutes } = await load();
    expect(workingMinutes(STATUS)).toEqual({ minutes: 20, interrupted: 0 });
  });

  it('AC3: two breaks (40 and 30 minutes) → 130 − 70 = 60, interrupted 2', async () => {
    const { workingMinutes } = await load();
    const two = WITH_BREAK.replace('Decisions at start', 'Resumed: 2026-12-14T12:00:00Z\nDecisions at start') + '- 2026-12-14T12:00:00Z · resumed · after a break\n- 2026-12-14T12:10:00Z · C4 · fixed\n';
    expect(workingMinutes(two)).toEqual({ minutes: 60, interrupted: 2 });
  });

  it('AC3: log lines without a parsable ISO time are ignored; times with an offset count as the same instant', async () => {
    const { workingMinutes } = await load();
    const noisy = WITH_BREAK.replace('Started: 2026-12-14T10:00:00Z', 'Started: 2026-12-14T17:00:00+07:00') + '- soon · C9 · no time\n- 11:45 · C9 · no date\n- 2026-99-99T99:99:99Z · C9 · bad\n';
    expect(workingMinutes(noisy)).toEqual({ minutes: 50, interrupted: 1 });
  });

  it('AC3: a bullet with a time in a section after ## Log (next ## or # heading) does not count', async () => {
    const { workingMinutes } = await load();
    for (const heading of ['## Follow-ups', '# Notes']) {
      expect(workingMinutes(`${WITH_BREAK}\n${heading}\n- 2026-12-14T23:00:00Z · later · not a log line\n`), heading).toEqual({ minutes: 50, interrupted: 1 });
    }
  });

  it('AC1: a line added to a Log that sits before another heading lands before that heading even with a time-bullet after it', async () => {
    const { addLogLine } = await load();
    const text = `${STATUS}\n## Follow-ups\n- 2026-12-14T23:00:00Z · later · x\n`;
    const out = addLogLine(text, '2026-12-14T10:30:05Z', 'C2', 'done').split('\n');
    expect(out.indexOf('- 2026-12-14T10:30:05Z · C2 · done')).toBeLessThan(out.indexOf('## Follow-ups'));
  });

  it('AC3: no Started: line → null', async () => {
    const { workingMinutes } = await load();
    expect(workingMinutes('# demo\n\n## Log\n- 2026-12-14T10:10:00Z · C0 · branch\n')).toBeNull();
  });
});

describe.skipIf(!HAS_VIBE)('log (CLI)', () => {
  it('AC1: appends one line with the clock of the call as the last line under ## Log of the open part, keeping every other byte', async () => {
    const p = await project();
    await p.write(STATUS_REL(PART), STATUS);
    const before = Date.now();
    const r = await p.run(['log', 'C2', 'code', 'is', 'green']);
    const after = Date.now();
    expect(r.exitCode, r.stderr).toBe(0);
    const out = await readFile(path.join(p.dir, STATUS_REL(PART)), 'utf8');
    expect(out.startsWith(STATUS)).toBe(true);
    const added = out.slice(STATUS.length).replace(/\n+$/, '');
    const m = new RegExp(`^- (${ISO.source}) · C2 · code is green$`).exec(added);
    expect(m, added).not.toBeNull();
    const t = Date.parse(m?.[1] ?? '');
    expect(t).toBeGreaterThanOrEqual(before - 2000);
    expect(t).toBeLessThanOrEqual(after + 2000);
  });

  it('AC1: no open part and no --spec → exit 1 with a plain message, nothing written', async () => {
    const p = await project();
    const none = await p.run(['log', 'C1', 'x']);
    expect(none.exitCode).toBe(1);
    expect(none.stderr.trim()).not.toBe('');
    expect(none.stderr).not.toMatch(/unknown command/i);
    await p.write(STATUS_REL(PART), STATUS.replace('| todo |', '| done |'));
    const closed = await p.run(['log', 'C1', 'x']);
    expect(closed.exitCode).toBe(1);
    expect(await readFile(path.join(p.dir, STATUS_REL(PART)), 'utf8')).toBe(STATUS.replace('| todo |', '| done |'));
  });

  it('AC1: --spec <dir> names one part, also a closed one (relative and absolute path)', async () => {
    const p = await project();
    const closed = STATUS.replace('| todo |', '| done |');
    await p.write(STATUS_REL(PART), closed);
    const rel = await p.run(['log', '--spec', `.maestrokit/specs/${PART}`, 'C5', 'closed']);
    expect(rel.exitCode, rel.stderr).toBe(0);
    const abs = await p.run(['log', '--spec', path.join(p.dir, '.maestrokit', 'specs', PART), 'C5', 'again']);
    expect(abs.exitCode, abs.stderr).toBe(0);
    const out = await readFile(path.join(p.dir, STATUS_REL(PART)), 'utf8');
    expect(out.startsWith(closed)).toBe(true);
    expect(out).toMatch(/· C5 · closed\n[\s\S]*· C5 · again/);
  });

  it('AC1: a status.md without ## Log gets the heading once', async () => {
    const p = await project();
    const bare = '# demo\nStarted: 2026-12-14T10:00:00Z\n\n| C5 close | main | todo |\n';
    await p.write(STATUS_REL(PART), bare);
    expect((await p.run(['log', 'C0', 'a'])).exitCode).toBe(0);
    expect((await p.run(['log', 'C1', 'b'])).exitCode).toBe(0);
    const out = await readFile(path.join(p.dir, STATUS_REL(PART)), 'utf8');
    expect(out.startsWith(bare)).toBe(true);
    expect(out.match(/^## Log$/gm)).toHaveLength(1);
    expect(out).toMatch(/· C0 · a\n- .* · C1 · b/);
  });

  it('AC2: --resumed writes Resumed: after the Started: line and a `resumed · after a break` log line; no run.md is created without a chain', async () => {
    const p = await project();
    await p.write(STATUS_REL(PART), STATUS);
    const r = await p.run(['log', '--resumed']);
    expect(r.exitCode, r.stderr).toBe(0);
    const out = await readFile(path.join(p.dir, STATUS_REL(PART)), 'utf8');
    const ls = out.split('\n');
    const i = ls.indexOf('Started: 2026-12-14T10:00:00Z');
    expect(ls[i + 1]).toMatch(new RegExp(`^Resumed: ${ISO.source}$`));
    expect(out).toMatch(new RegExp(`\\n- ${ISO.source} · resumed · after a break\\n?$`));
    const stripped = out.replace(/^Resumed: .*\n/m, '').replace(/^- .* · resumed · after a break\n/m, '');
    expect(stripped).toBe(STATUS);
    expect(await exists(path.join(p.dir, '.maestrokit', 'run.md'))).toBe(false);
  });

  it('AC2: with a chain run.md it also writes Resumed: there and removes the Paused: line, keeping the rest', async () => {
    const p = await project();
    await p.write(STATUS_REL(PART), STATUS);
    const run = ['# Run', 'Started: 2026-12-14T09:00:00Z', 'Paused: 2026-12-14T10:30:00Z', 'Next: part-b — tests — read: spec.md', '', '| Part | State |', '|---|---|', '| a | done |', ''].join('\n');
    await p.write('.maestrokit/run.md', run);
    const r = await p.run(['log', '--resumed']);
    expect(r.exitCode, r.stderr).toBe(0);
    const out = await readFile(path.join(p.dir, '.maestrokit', 'run.md'), 'utf8');
    expect(out).toMatch(new RegExp(`^Resumed: ${ISO.source}$`, 'm'));
    expect(out).not.toMatch(/^Paused:/m);
    expect(out.split('\n').filter((l) => !l.startsWith('Resumed:'))).toEqual(run.split('\n').filter((l) => !l.startsWith('Paused:')));
  });

  it('AC1: a newline or a heading in the step or result words cannot add a line or a heading: one log line, whitespace collapsed', async () => {
    const p = await project();
    await p.write(STATUS_REL(PART), STATUS);
    const r = await p.run(['log', 'C9', 'a\n## Injected\n\n  b\t c']);
    expect(r.exitCode, r.stderr).toBe(0);
    const out = await readFile(path.join(p.dir, STATUS_REL(PART)), 'utf8');
    expect(out.startsWith(STATUS)).toBe(true);
    const added = out.slice(STATUS.length).replace(/\n+$/, '');
    expect(added.split('\n')).toHaveLength(1);
    expect(added).toMatch(new RegExp(`^- ${ISO.source} · C9 · a ## Injected b c$`));
    expect(out.match(/^## /gm)).toHaveLength((STATUS.match(/^## /gm) ?? []).length);
  });

  it('AC4: CRLF status.md keeps every original byte', async () => {
    const p = await project();
    const crlf = STATUS.replace(/\n/g, '\r\n');
    await writeText(path.join(p.dir, STATUS_REL(PART)), crlf);
    expect((await p.run(['log', 'C2', 'ok'])).exitCode).toBe(0);
    expect((await readFile(path.join(p.dir, STATUS_REL(PART)), 'utf8')).startsWith(crlf)).toBe(true);
  });

  it.skipIf(process.platform !== 'win32')('AC4: a Windows path (backslashes) names the part on Windows', async () => {
    const p = await project();
    await p.write(STATUS_REL(PART), STATUS);
    const r = await p.run(['log', '--spec', `.maestrokit\\specs\\${PART}`, 'C2', 'win']);
    expect(r.exitCode, r.stderr).toBe(0);
  });
});

describe.skipIf(!HAS_VIBE)('minutes (CLI)', () => {
  it('AC3: prints one line `minutes: <n> · interrupted: <k>` and changes no file', async () => {
    const p = await project();
    await p.write(STATUS_REL(PART), WITH_BREAK);
    const r = await p.run(['minutes']);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('minutes: 50 · interrupted: 1');
    expect(await readFile(path.join(p.dir, STATUS_REL(PART)), 'utf8')).toBe(WITH_BREAK);
  });

  it('AC3: --json prints { "minutes": n, "interrupted": k }; --spec <dir> picks the part', async () => {
    const p = await project();
    await p.write(STATUS_REL('2026-12-14-closed'), WITH_BREAK.replace('| todo |', '| done |'));
    const r = await p.run(['minutes', '--spec', '.maestrokit/specs/2026-12-14-closed', '--json']);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ minutes: 50, interrupted: 1 });
  });

  it('AC3: no Started: line → exit 1 with a plain message', async () => {
    const p = await project();
    await p.write(STATUS_REL(PART), '# demo\n\n| C5 close | main | todo |\n\n## Log\n- 2026-12-14T10:10:00Z · C0 · branch\n');
    const r = await p.run(['minutes']);
    expect(r.exitCode).toBe(1);
    expect(r.stderr.trim()).not.toBe('');
    expect(r.stderr).not.toMatch(/unknown command/i);
  });

  it('AC3: bullets with a time in a later section are not counted (the Log ends at the next heading)', async () => {
    const p = await project();
    await p.write(STATUS_REL(PART), `${WITH_BREAK}\n## Follow-ups\n- 2026-12-14T23:00:00Z · later · not a log line\n`);
    expect((await p.run(['minutes'])).stdout.trim()).toBe('minutes: 50 · interrupted: 1');
  });

  it('AC3: no open part and no --spec → exit 1', async () => {
    const p = await project();
    const r = await p.run(['minutes']);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).not.toMatch(/unknown command/i);
  });

  it('AC3: log then minutes agree: a fresh part with Started: now reports 0 minutes and 0 interrupted', async () => {
    const p = await project();
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    await p.write(STATUS_REL(PART), STATUS.replace('2026-12-14T10:00:00Z', now).replace(/^- 2026-12-14T10:\d\d:00Z .*\n/gm, ''));
    expect((await p.run(['log', 'C0', 'start'])).exitCode).toBe(0);
    expect((await p.run(['minutes'])).stdout.trim()).toBe('minutes: 0 · interrupted: 0');
  });
});

describe.skipIf(!HAS_VIBE)('AC4: the commands belong to the flow editions only', () => {
  it('AC4: the dev edition lists neither log nor minutes in --help and answers an unknown command', async () => {
    const cwd = await makeTempDir();
    cleanup.push(cwd);
    const help = await runDev(['--help'], cwd);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).not.toMatch(/^\s+(log|minutes)\b/m);
    for (const c of ['log', 'minutes']) {
      const r = await runDev([c], cwd);
      expect(r.exitCode, c).toBe(2);
      expect(r.stderr, c).toMatch(/unknown command/i);
    }
  });

  it('AC4: the vibe edition lists both next to lookup and close-check', async () => {
    const cwd = await makeTempDir();
    cleanup.push(cwd);
    const help = await runVibe(['--help'], cwd);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toMatch(/^\s+log\b/m);
    expect(help.stdout).toMatch(/^\s+minutes\b/m);
    expect(help.stdout).toContain('lookup');
  });
});

describe.skipIf(!HAS_VIBE)('AC5: both commands are allowed without a prompt', () => {
  it('AC5: init writes a Claude Code allow rule and a Codex rule that cover `npx maestrokit-vibe log` and `minutes`', async () => {
    const p = await codexProject(cleanup);
    const r = await p.run(['init', '--agent', 'both', '--learn', 'skip']);
    expect(r.exitCode, r.stderr).toBe(0);
    const settings = JSON.parse(await readFile(p.abs('.claude/settings.local.json'), 'utf8')) as { permissions?: { allow?: string[] } };
    const covers = (cmd: string): boolean =>
      (settings.permissions?.allow ?? []).some((rule) => {
        const m = /^Bash\((.*?)(:\*)?\)$/.exec(rule);
        return m !== null && cmd.startsWith(m[1] ?? '\0');
      });
    for (const c of ['npx maestrokit-vibe log C1 x', 'npx maestrokit-vibe log --resumed', 'npx maestrokit-vibe minutes']) expect(covers(c), c).toBe(true);
    const rules = await readFile(p.abs('.codex/rules/maestrokit.rules'), 'utf8');
    expect(rules).toMatch(/prefix_rule\(pattern=\["npx", "maestrokit-vibe"(, "(log|minutes)")?\], decision="allow"\)/);
  });
});
