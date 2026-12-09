// One mk-tester per flow: /mk-feat and /mk-fix start the tester once, record its id, and message that same tester for
// later steps; a fresh start is the fallback. Content checks by file + keywords, never whole sentences.
import { readFile } from 'node:fs/promises';
import { execa, execaSync } from 'execa';
import { describe, expect, it } from 'vitest';
import { changesetPath, fileAt, hasRootFile, WORKSPACE_ROOT } from '../helpers/repo-root.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');

const MK_FEAT = 'commands/mk-feat.md';
const MK_FIX = 'commands/mk-fix.md';
const MK_TESTER = 'agents/tester/mk-tester.md';
const MK_TEST = 'agents/tester/skills/mk-test/SKILL.md';
const BASE = '031bd08';
/** True when both commits exist in this repo: the public copy has none of the private history. */
const hasCommits = ['031bd08', '3562954'].every((c) => execaSync('git', ['cat-file', '-e', `${c}^{commit}`], { cwd: WORKSPACE_ROOT, reject: false }).exitCode === 0);

/** The `- **Tester…**` bullet with its continuation lines, up to the next other `- **` bullet. */
function testerBullet(text: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith('- **Tester'));
  if (start === -1) throw new Error('no "- **Tester" bullet');
  const end = lines.findIndex((l, i) => i > start && l.startsWith('- **') && !l.startsWith('- **Tester'));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

/** The fenced block under `## status.md template`. */
function statusTemplate(text: string): string {
  const m = /## status\.md template\n```[^\n]*\n([\s\S]*?)\n```/.exec(text);
  if (!m) throw new Error('no status.md template block');
  return m[1] ?? '';
}

const version = (text: string): string | undefined => /^version:\s*(\S+)\s*$/m.exec(text)?.[1];

describe('/mk-feat Tester bullet: start once, continue by message (AC1, AC2, AC3)', () => {
  it('AC1: starts one mk-tester at step 3 and writes `Tester id: <id>` in status.md', async () => {
    const b = testerBullet(await read(MK_FEAT));
    expect(b).toMatch(/one `?mk-tester`?/i);
    expect(b).toMatch(/step 3/);
    expect(b).toContain('Tester id: <id>');
    expect(b).toContain('status.md');
  });

  it('AC1: step 5 and any re-check message that same tester (Claude Code: SendMessage to the id)', async () => {
    const b = testerBullet(await read(MK_FEAT));
    expect(b).toMatch(/step 5/);
    expect(b).toMatch(/same tester/i);
    expect(b).toContain('SendMessage');
    expect(b).toMatch(/Claude Code/);
  });

  it('AC1: the old "fresh tester for step 3 and for step 5 round 1" rule is gone', async () => {
    const b = testerBullet(await read(MK_FEAT));
    expect(b).not.toMatch(/start a fresh `?mk-tester`? for step 3/i);
    expect(b).not.toMatch(/Start a fresh tester again/i);
  });

  it('AC2: falls back to a fresh mk-tester (reads test-report.md first, replaces the `Tester id:` line)', async () => {
    const b = testerBullet(await read(MK_FEAT));
    expect(b).toMatch(/fresh `?mk-tester`?/i);
    expect(b).toContain('test-report.md');
    expect(b).toMatch(/replace/i);
    expect(b).toContain('`Tester id:`');
  });

  it.each([
    ['no id', /no id/i],
    ['the agent tool cannot message a finished subagent', /cannot message/i],
    ['the message fails', /message fails/i],
    ['the context is too large', /too large/i],
  ])('AC2: fallback trigger — %s', async (_name, re) => {
    expect(testerBullet(await read(MK_FEAT))).toMatch(re);
  });

  it('AC3: after a fix main re-runs verify and the test_related of the F* items itself', async () => {
    const b = testerBullet(await read(MK_FEAT));
    expect(b).toMatch(/re-run verify/);
    expect(b).toContain('test_related');
    expect(b).toContain('F*');
  });

  it('AC3: the tester is messaged again only for findings that need judgement (COST/ROT)', async () => {
    const b = testerBullet(await read(MK_FEAT));
    const line = b.split('\n').find((l) => /COST/.test(l) && /ROT/.test(l));
    expect(line, 'no COST/ROT line').toBeDefined();
    expect(line).toMatch(/message|SendMessage/i);
    expect(line).not.toMatch(/fresh tester again/i);
  });

  it('AC4: `testerModel` still applies at the first start', async () => {
    const b = testerBullet(await read(MK_FEAT));
    expect(b).toContain('testerModel');
    expect(b).toContain('Tester model:');
    expect(b).toMatch(/first (tester )?start/i);
  });
});

describe('status.md templates carry `Tester id: —` (AC4)', () => {
  it.each([[MK_FEAT], [MK_FIX]])('AC4: %s template has `Tester id: —` right after `Tester model:`', async (rel) => {
    const lines = statusTemplate(await read(rel)).split('\n');
    const i = lines.findIndex((l) => l.startsWith('Tester model:'));
    expect(i, 'no Tester model line').toBeGreaterThan(-1);
    const idLine = lines.findIndex((l) => l === 'Tester id: —');
    expect(idLine, 'no `Tester id: —` line').toBeGreaterThan(-1);
    expect(Math.abs(idLine - i)).toBe(1);
  });
});

describe('/mk-fix Tester bullet (AC5)', () => {
  it('AC5: starts one mk-tester at step 2 and records `Tester id: <id>`', async () => {
    const b = testerBullet(await read(MK_FIX));
    expect(b).toMatch(/one `?mk-tester`?/i);
    expect(b).toMatch(/step 2/);
    expect(b).toContain('Tester id: <id>');
  });

  it('AC5: step 5 and any re-check continue that same tester (SendMessage to the id)', async () => {
    const b = testerBullet(await read(MK_FIX));
    expect(b).toMatch(/step 5/);
    expect(b).toMatch(/same tester/i);
    expect(b).toContain('SendMessage');
  });

  it('AC5: the old "fresh mk-tester for step 2 and for step 5 round 1" rule is gone', async () => {
    expect(testerBullet(await read(MK_FIX))).not.toMatch(/start a fresh `?mk-tester`? for step 2/i);
  });

  it('AC5: the fresh-start fallback and the re-check rules are kept (as in mk-feat.md)', async () => {
    const b = testerBullet(await read(MK_FIX));
    expect(b).toMatch(/fresh `?mk-tester`?/i);
    expect(b).toMatch(/no id|too large/i);
    expect(b).toContain('test-report.md');
    expect(b).toContain('test_related');
    expect(b).toContain('Tester model:');
  });
});

describe('mk-tester agent file and mk-test skill (AC6)', () => {
  it('AC6: mk-tester.md no longer says it is started fresh for one call', async () => {
    const t = await read(MK_TESTER);
    expect(t).not.toMatch(/started fresh for one call/i);
  });

  it('AC6: mk-tester.md says one tester serves the whole flow and gets later steps as messages', async () => {
    const t = await read(MK_TESTER);
    expect(t).toMatch(/one tester/i);
    expect(t).toMatch(/whole flow/i);
    expect(t).toMatch(/message/i);
  });

  it('AC6: mk-tester.md — started fresh mid-flow, it reads test-report.md first', async () => {
    const t = await read(MK_TESTER);
    const line = t.split('\n').find((l) => /fresh/i.test(l) && /mid-flow/i.test(l));
    expect(line, 'no fresh mid-flow line').toBeDefined();
    expect(line).toContain('test-report.md');
    expect(line).toMatch(/first/i);
  });

  it('AC6: mk-test re-check line drops "(you are started fresh)"', async () => {
    const t = await read(MK_TEST);
    expect(t).not.toContain('you are started fresh');
    expect(t).toMatch(/Re-check after a fix/);
  });

  it('AC6: mk-test version bumped (minor) from 1.7.0', async () => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version(await read(MK_TEST)) ?? '');
    expect(m, 'version is not semver').not.toBeNull();
    const [maj, min] = [Number(m?.[1]), Number(m?.[2])];
    expect(maj > 1 || (maj === 1 && min > 7)).toBe(true);
  });
});

// the git base and the changeset exist in the private repo only
describe.skipIf(!hasRootFile('.changeset'))('scope guards (AC7, AC8, AC9)', () => {
  it.skipIf(!hasCommits)('AC7: nothing under packages/*/src/ changed by this feature (base → its last commit)', async () => {
    const r = await execa('git', ['diff', '--name-only', BASE, '3562954', '--', 'packages/dev/src', 'packages/core/src'], {
      cwd: WORKSPACE_ROOT,
      reject: false,
    });
    expect(r.exitCode).toBe(0);
    expect(r.stdout.trim()).toBe('');
  });

  it.skipIf(!hasCommits)('AC8: the request-routing byte-budget test file is unchanged by this feature (base → its last commit)', async () => {
    const r = await execa('git', ['diff', '--name-only', BASE, '3562954', '--', 'packages/dev/test/repo/request-routing-content.test.ts'], {
      cwd: WORKSPACE_ROOT,
      reject: false,
    });
    expect(r.exitCode).toBe(0);
    expect(r.stdout.trim()).toBe('');
  });

  it('AC9: a patch changeset for maestrokit names the one-tester change', async () => {
    const text = await readFile(changesetPath('one-tester-per-flow.md'), 'utf8').catch(() => '');
    expect(text).toMatch(/^"maestrokit": patch$/m);
    expect(text).toMatch(/tester/i);
    // public-safe: no internal IDs
    expect(text).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
