import { afterEach, describe, expect, it } from 'vitest';
import { removeDir } from '../helpers/temp.js';
import { HAS_VIBE } from './helpers.js';
import { flowProject, PART, type FlowProject } from './flow-tools-helpers.js';

// close-check: an unreadable `Started:` value is a problem; a missing or valid line keeps today's behaviour. Skipped without packages/vibe.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<FlowProject> {
  const p = await flowProject();
  cleanup.push(p.root, p.env.HOME ?? '');
  return p;
}
/** Source changed, knowledge note current, a notes file newer than any plausible start. */
async function changed(p: FlowProject): Promise<void> {
  await p.write('src/new.ts', 'export const n = 1;\n');
  await p.knowledge(['src/a.ts', 'src/b.ts', 'src/new.ts']);
  await p.touch('.maestrokit/notes/topics/pasta.md', 120);
}
const lines = (out: string): string[] => out.split('\n').filter((l) => l.startsWith('close-check:'));
const MESSAGE = 'notes: the Started: line of status.md is not a date (yesterday) — write an ISO 8601 time, e.g. 2026-12-09T08:00:00Z';

describe.skipIf(!HAS_VIBE)('AC1: close-check with an unreadable Started: value', () => {
  it('AC1: `Started: yesterday` gives the problem line with the value and an example, exit 1', async () => {
    const p = await project();
    await p.status(PART, { started: 'yesterday' });
    await changed(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(lines(r.stdout)).toHaveLength(1);
    expect(lines(r.stdout)[0]).toContain(MESSAGE);
  });

  it('AC1: no fallback to the birth time: a notes file newer than status.md does not hide it', async () => {
    const p = await project();
    await p.status(PART, { started: 'yesterday' });
    await changed(p);
    await p.touch('.maestrokit/notes/index.md', 300);
    expect((await p.run(['close-check'])).exitCode).toBe(1);
  });

  it('AC1: an impossible date (`2026-13-45`) is a problem too, naming the value', async () => {
    const p = await project();
    await p.status(PART, { started: '2026-13-45' });
    await changed(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(1);
    expect(lines(r.stdout).join('\n')).toContain('is not a date (2026-13-45)');
  });

  it('AC1: the notes check does not run with `Notes: none —`, so a bad Started: is not reported', async () => {
    const p = await project();
    await p.status(PART, { started: 'yesterday', notesNone: 'wording only' });
    await changed(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC1: the notes check does not run when no source file changed, so a bad Started: is not reported', async () => {
    const p = await project();
    await p.status(PART, { started: 'yesterday' });
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });
});

describe.skipIf(!HAS_VIBE)('AC1: missing and valid Started: keep today\'s behaviour', () => {
  it('AC1: a missing Started: line falls back to the birth time of status.md: ok with a newer notes file', async () => {
    const p = await project();
    await p.status(PART);
    await changed(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });

  it('AC1: a valid ISO Started: before a notes edit is ok', async () => {
    const p = await project();
    await p.status(PART, { started: new Date(Date.now() - 7_200_000).toISOString() });
    await changed(p);
    const r = await p.run(['close-check']);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('close-check: ok');
  });
});
