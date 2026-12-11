import { existsSync, readFileSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { frontmatterOf } from './helpers/content.js';
import { setupProject } from './helpers/setup.js';
import { makeTempDir, removeDir, sha256Hex } from './helpers/temp.js';
import { repoPath } from './helpers/repo-root.js';
import { HAS_VIBE, runDev, runVibe, VIBE_ROOT, DEV_ROOT } from './vibe/helpers.js';

// Review highs — the six high findings of the 12-11 review. Content checks use tolerant regexes (never exact wording);
// the engine behaviour is in integration/review-highs-stale.test.ts and vibe/review-highs-close-check.test.ts.
const BASE = 'c696306198227d5c12dbae4029fa43ece274ff14'; // the commit the part branched from
const vibe = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
const dev = (rel: string): string => path.join(DEV_ROOT, ...rel.split('/'));
const read = (abs: string): string => (existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '');
const lineCount = (t: string): number => t.replace(/\n$/, '').split('\n').length;
const version = (src: string): number[] => (/^version:\s*(\d+)\.(\d+)\.(\d+)/m.exec(src)?.slice(1, 4) ?? ['0', '0', '0']).map(Number);
const newer = (a: number[], b: number[]): boolean => (a[0]! !== b[0]! ? a[0]! > b[0]! : a[1]! !== b[1]! ? a[1]! > b[1]! : a[2]! > b[2]!);

/** The text of `## <heading>…` up to the next `## ` heading ('' when missing). */
function section(text: string, heading: RegExp): string {
  const ls = text.split('\n');
  const start = ls.findIndex((l) => /^##\s/.test(l) && heading.test(l));
  if (start === -1) return '';
  const end = ls.findIndex((l, i) => i > start && /^##\s/.test(l));
  return ls.slice(start, end === -1 ? undefined : end).join('\n');
}

/** The file as it was at the branch point, or null when that commit is not in this clone (shallow or public copy). */
async function atBase(rel: string): Promise<string | null> {
  const r = await execa('git', ['show', `${BASE}:${rel}`], { cwd: repoPath('.'), reject: false });
  return r.exitCode === 0 ? String(r.stdout).replace(/\r\n/g, '\n') : null;
}

const ASSIST = 'shared/mk-assist/SKILL.md';

describe.skipIf(!HAS_VIBE)('AC1: mk-assist fast path gate', () => {
  const t = read(vibe(ASSIST));
  const fast = section(t, /^##\s+Fast path/i);

  it('AC1: the fast path ends when `maestrokit-vibe verify` exits 0, then the part commit', () => {
    expect(fast).not.toBe('');
    expect(fast).toMatch(/maestrokit-vibe verify/);
    expect(fast).toMatch(/exits?\s+0/);
    expect(fast).toMatch(/commit/i);
  });

  it('AC1: the fast path no longer requires close-check', () => {
    expect(fast).not.toBe('');
    expect(fast).not.toMatch(/close-check/);
  });

  it('AC1: §End of every part says which gate applies to which path', () => {
    const end = section(t, /^##\s+End of every part/i);
    expect(end).not.toBe('');
    expect(end).toMatch(/close-check/);
    expect(end).toMatch(/\bverify\b/);
    expect(end).toMatch(/fast path/i);
  });

  it('AC1: still at most 80 lines', () => {
    expect(lineCount(t)).toBeLessThanOrEqual(80);
  });

  it('AC1: the version is greater than the one at the branch point', async () => {
    const was = await atBase(`packages/vibe/${ASSIST}`);
    if (was === null) return;
    expect(newer(version(t), version(was))).toBe(true);
  });
});

describe.skipIf(!HAS_VIBE)('AC2: first commit before Base', () => {
  const t = read(vibe(ASSIST));
  const save = section(t, /^##\s+Save work before a part/i);

  it('AC2: no commit yet (`git rev-parse HEAD` fails) → an empty first commit "Start" before `Base:` is taken', () => {
    expect(save).not.toBe('');
    expect(save).toMatch(/git rev-parse HEAD/);
    expect(save).toMatch(/--allow-empty/);
    expect(save).toMatch(/["“]Start["”]/);
    // the empty commit is described before the sentence that takes `Base:`
    expect(save.search(/--allow-empty/)).toBeLessThan(save.search(/Base:/));
  });

  it('AC2: identity missing → the same two-line hint as the part commit', () => {
    expect(save).toMatch(/git config user\.name/);
    expect(save).toMatch(/git config user\.email/);
  });

  it('AC2: vibe mk-rules R6 lists the first commit among the allowed git writes', () => {
    const rules = read(vibe('rules/mk-rules.md'));
    const r6 = rules.split('\n').find((l) => /\*\*R6/.test(l)) ?? '';
    expect(r6).toMatch(/allow-empty|first commit|empty commit/i);
    // the count stays a stated count of the allowed writes
    expect(r6).toMatch(/Exactly (four|five|six) git writes/);
  });
});

describe('AC3: knowledge templates show a Sources example row', () => {
  const ROW = /^\|\s*`?[\w./@-]+\.\w+`?\s*\|\s*(?:[0-9a-f]{7,40}|<[^>|]+>)\s*\|/im;
  const sourcesOf = (t: string): string => t.slice(t.search(/^## Sources/m));

  it.skipIf(!HAS_VIBE)('AC3: the vibe mk-knowledge template has one example row under `## Sources`', () => {
    const src = sourcesOf(read(vibe('shared/mk-knowledge/SKILL.md')));
    expect(src).toMatch(ROW);
  });

  it('AC3: the dev mk-knowledge template has one example row under `## Sources`', () => {
    const src = sourcesOf(read(dev('shared/mk-knowledge/SKILL.md')));
    expect(src).toMatch(ROW);
  });
});

describe.skipIf(!HAS_VIBE)('AC5: vibe mk-knowledge names the NO-NOTE line and the escape line', () => {
  it('AC5: mk-knowledge mentions `NO-NOTE` and the `Knowledge: none` escape', () => {
    const t = read(vibe('shared/mk-knowledge/SKILL.md'));
    expect(t).toContain('NO-NOTE');
    expect(t).toContain('Knowledge: none');
  });
});

describe.skipIf(!HAS_VIBE)('AC6: the assistant rule is for the main conversation only', () => {
  const rule = read(vibe('rules/mk-assistant.md'));
  const opening = rule.split('\n').filter((l) => l.trim() !== '' && !/^#/.test(l))[0] ?? '';

  it('AC6: the rule opens by saying it is for the main conversation only and mk-developer / mk-tester ignore it', () => {
    expect(opening).toMatch(/main conversation/i);
    expect(opening).toMatch(/mk-developer/);
    expect(opening).toMatch(/mk-tester/);
    expect(opening).toMatch(/ignore/i);
  });

  it('AC6: the rule stays under 900 bytes', () => {
    expect(Buffer.byteLength(rule, 'utf8')).toBeLessThan(900);
  });

  it.each(['agents/developer/mk-developer.md', 'agents/tester/mk-tester.md'])('AC6: %s says it in one line', (f) => {
    const line = read(vibe(f)).split('\n').find((l) => /main conversation/i.test(l) && /ignore|does not apply|not for/i.test(l));
    expect(line, `${f}: a line saying the assistant rule is for the main conversation and the agent ignores it`).toBeDefined();
  });

  it('AC6: no new always-on rule file (only mk-ask and mk-assistant outside mk-rules)', async () => {
    const files = (await readdir(vibe('rules'))).sort();
    expect(files).toEqual(['mk-ask.md', 'mk-assistant.md', 'mk-rules.md']);
  });

  const cleanup: string[] = [];
  afterEach(async () => {
    for (const d of cleanup.splice(0)) await removeDir(d);
  });
  it('AC6: the Codex AGENTS.md block carries the same opening text', async () => {
    const s = await setupProject('bare');
    const home = await makeTempDir('mk-home-');
    cleanup.push(s.root, home);
    const r = await runVibe(['init', '--agent', 'codex', '--learn', 'skip'], s.projectDir, { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root });
    expect(r.exitCode, r.stderr).toBe(0);
    const agents = (await readFile(path.join(s.projectDir, 'AGENTS.md'), 'utf8')).replace(/\r\n/g, '\n');
    expect(opening).not.toBe('');
    expect(agents).toContain(opening);
    expect(agents).toMatch(/main conversation/i);
  });
});

describe('AC7: Claude Code commands are user-only', () => {
  const cleanup: string[] = [];
  afterEach(async () => {
    for (const d of cleanup.splice(0)) await removeDir(d);
  });
  async function installed(agent: string): Promise<{ dir: string; env: Record<string, string> }> {
    const s = await setupProject('bare');
    const home = await makeTempDir('mk-home-');
    cleanup.push(s.root, home);
    const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
    const r = await runDev(['init', '--agent', agent, '--learn', 'skip'], s.projectDir, env);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    return { dir: s.projectDir, env };
  }
  const KEY = /^disable-model-invocation:\s*true\s*$/m;
  const keyCount = (t: string): number => (t.match(/^disable-model-invocation:/gm) ?? []).length;

  it('AC7: every installed .claude/commands/mk-*.md has `disable-model-invocation: true` in its front matter, once', async () => {
    const { dir } = await installed('claude');
    const cmdDir = path.join(dir, '.claude', 'commands');
    const names = (await readdir(cmdDir)).filter((f) => /^mk-.*\.md$/.test(f));
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) {
      const t = (await readFile(path.join(cmdDir, n), 'utf8')).replace(/\r\n/g, '\n');
      const fm = frontmatterOf(t);
      expect(fm, `${n}: front matter`).not.toBeNull();
      expect(fm, n).toMatch(KEY);
      expect(keyCount(fm ?? ''), `${n}: key once`).toBe(1);
      expect(fm, `${n}: keeps its description`).toMatch(/^description:/m);
    }
  });

  it('AC7: the Codex and Antigravity installs carry no such key (they have their own guard)', async () => {
    for (const agent of ['codex', 'antigravity']) {
      const { dir } = await installed(agent);
      const hits: string[] = [];
      for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
        if (!e.isFile()) continue;
        const abs = path.join(e.parentPath, e.name);
        if (abs.includes(`${path.sep}.git${path.sep}`)) continue;
        if (/^disable-model-invocation:/m.test(await readFile(abs, 'utf8'))) hits.push(path.relative(dir, abs));
      }
      expect(hits, agent).toEqual([]);
    }
  });

  it('AC7: the Cursor install keeps exactly one `disable-model-invocation: true` per flow skill (no duplicate key)', async () => {
    const { dir } = await installed('cursor');
    const skills = path.join(dir, '.cursor', 'skills');
    const flows = (await readdir(skills)).filter((n) => /^mk-(feat|fix|doc|learn)/.test(n));
    expect(flows.length).toBeGreaterThan(0);
    for (const n of flows) {
      const fm = frontmatterOf((await readFile(path.join(skills, n, 'SKILL.md'), 'utf8')).replace(/\r\n/g, '\n')) ?? '';
      expect(fm, n).toMatch(KEY);
      expect(keyCount(fm), n).toBe(1);
    }
  });

  it('AC7: update adds the key to an existing install like any content change', async () => {
    const { dir, env } = await installed('claude');
    const cmdDir = path.join(dir, '.claude', 'commands');
    const recordFile = path.join(dir, '.maestrokit', 'install.json');
    const record = JSON.parse(await readFile(recordFile, 'utf8')) as { packageVersion: string; files: { path: string; sha256: string }[] };
    // simulate an install made before the change: key removed, record matches the stripped bytes, older package version
    for (const f of record.files) {
      if (!/^\.claude\/commands\/mk-.*\.md$/.test(f.path)) continue;
      const abs = path.join(dir, ...f.path.split('/'));
      const old = (await readFile(abs, 'utf8')).replace(/^disable-model-invocation:.*\r?\n/m, '');
      await writeFile(abs, old);
      f.sha256 = sha256Hex(Buffer.from(old));
    }
    record.packageVersion = '0.0.1';
    await writeFile(recordFile, `${JSON.stringify(record, null, 2)}\n`);
    expect(KEY.test(await readFile(path.join(cmdDir, 'mk-feat.md'), 'utf8'))).toBe(false);
    const r = await runDev(['update'], dir, env);
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    const names = (await readdir(cmdDir)).filter((f) => /^mk-.*\.md$/.test(f));
    for (const n of names) expect(frontmatterOf(await readFile(path.join(cmdDir, n), 'utf8')) ?? '', n).toMatch(KEY);
  });
});

describe('AC8: the changeset', () => {
  const root = repoPath('.');
  async function added(): Promise<string[] | null> {
    const diff = await execa('git', ['diff', '--name-only', '--diff-filter=A', BASE, '--', '.changeset'], { cwd: root, reject: false });
    const others = await execa('git', ['ls-files', '--others', '--exclude-standard', '--', '.changeset'], { cwd: root, reject: false });
    if (diff.exitCode !== 0 || others.exitCode !== 0) return null;
    return [...String(diff.stdout).split('\n'), ...String(others.stdout).split('\n')].filter((f) => /\.md$/.test(f) && !/README\.md$/.test(f) && !f.includes('/pre/'));
  }

  it('AC8: exactly one new changeset: maestrokit patch + maestrokit-vibe patch, plain text, no internal IDs', async () => {
    const files = await added();
    if (files === null) return; // no git history here (public copy)
    expect(files).toHaveLength(1);
    const t = read(path.join(root, files[0]!));
    const fm = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(t);
    expect(fm, 'front matter').not.toBeNull();
    const head = fm?.[1] ?? '';
    expect(head).toMatch(/^["']?maestrokit["']?:\s*patch\s*$/m);
    expect(head).toMatch(/^["']?maestrokit-vibe["']?:\s*patch\s*$/m);
    expect(head.split('\n').filter((l) => l.trim() !== '')).toHaveLength(2);
    const body = fm?.[2] ?? '';
    expect(body.trim().length).toBeGreaterThan(20);
    expect(body).not.toMatch(/\b[PDQ]\d{2,3}\b|spec\.md|`/);
  });
});
