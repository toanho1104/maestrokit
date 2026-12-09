import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { git, gitCommitAll } from '../helpers/git.js';
import { hasRootFile, repoPath } from '../helpers/repo-root.js';
import { makeTempDir, removeDir } from '../helpers/temp.js';

// Close check (AC1, AC2, AC5 content): `docs/dev/tools/close-check.mjs` is run from a temp git repo that has a `dev`
// branch and a feature branch. The stale part uses a tiny fake CLI at `packages/dev/dist/cli.js` inside the temp repo
// that prints the lines of `.fake-stale` and records its argv in `.fake-args` — fast and deterministic.
// Private-repo only: docs/ and CLAUDE.md are not in the public copy (the file is not synced either).

const PRIVATE = hasRootFile('CLAUDE.md');
const SCRIPT = 'docs/dev/tools/close-check.mjs';
const SPEC_STATUS = 'docs/dev/specs/2026-01-01-demo/status.md';
const FAKE_CLI = [
  "const fs = require('node:fs');",
  "fs.writeFileSync('.fake-args', process.argv.slice(2).join(' '));",
  "if (fs.existsSync('.fake-stale')) process.stdout.write(fs.readFileSync('.fake-stale', 'utf8'));",
  '',
].join('\n');

describe.skipIf(!PRIVATE)('close check — docs/dev/tools/close-check.mjs (AC1)', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const d of dirs.splice(0)) await removeDir(d);
  });

  const put = async (dir: string, rel: string, content: string): Promise<void> => {
    await mkdir(path.dirname(path.join(dir, ...rel.split('/'))), { recursive: true });
    await writeFile(path.join(dir, ...rel.split('/')), content);
  };

  /** A repo with a `dev` base commit, a fake built CLI (git-excluded) and the feature branch checked out. */
  async function makeRepo(o: { status?: string; stale?: string; withCli?: boolean } = {}): Promise<string> {
    const dir = await makeTempDir('mk-close-');
    dirs.push(dir);
    await git(dir, ['init', '-q', '-b', 'dev']);
    await put(dir, 'docs/dev/knowledge/index.md', '# index\n');
    await put(dir, 'docs/notes/index.md', '# notes\n');
    await put(dir, 'packages/dev/src/a.ts', 'export const a = 1;\n');
    await put(dir, 'packages/dev/commands/mk-x.md', 'x\n');
    await put(
      dir,
      'docs/dev/plan.md',
      '# plan\n\n| ID | Item | Flow |\n|---|---|---|\n| alpha | one | vibe |\n| beta | two | vibe |\n',
    );
    await put(
      dir,
      'docs/brainstorm/decisions.md',
      '# decisions\n\n| ID | Decision | Date |\n|---|---|---|\n| Dalpha | one | 11-20 |\n| Dbeta | two | 11-21 |\n| Dgamma | three | 11-22 |\n',
    );
    await put(dir, SPEC_STATUS, o.status ?? '# status\n| Step | State |\n|---|---|\n| C5 | todo |\n');
    await put(dir, '.git/info/exclude', 'packages/dev/dist/\n.fake-stale\n.fake-args\n');
    await gitCommitAll(dir, 'base');
    await git(dir, ['checkout', '-q', '-b', 'feat/x']);
    if (o.withCli !== false) await put(dir, 'packages/dev/dist/cli.js', FAKE_CLI);
    if (o.stale !== undefined) await put(dir, '.fake-stale', o.stale);
    return dir;
  }

  /** Change files and commit them on the feature branch. */
  const commit = async (dir: string, files: Record<string, string>): Promise<void> => {
    for (const [rel, content] of Object.entries(files)) await put(dir, rel, content);
    await gitCommitAll(dir, 'work');
  };

  const run = async (dir: string, args: string[] = []) => {
    const r = await execa(process.execPath, [repoPath(SCRIPT), ...args], { cwd: dir, reject: false, all: true });
    return { code: r.exitCode, out: r.all ?? '' };
  };

  it('AC1: nothing to report → "close-check: ok", exit 0, and it asks the built CLI for the knowledge freshness', async () => {
    const dir = await makeRepo();
    await commit(dir, { 'docs/dev/readme.md': 'doc\n' });
    const r = await run(dir);
    expect(r.out).toContain('close-check: ok');
    expect(r.code).toBe(0);
    expect(await readFile(path.join(dir, '.fake-args'), 'utf8')).toBe('stale --knowledge docs/dev/knowledge');
  });

  it.each(['CHANGED', 'MISSING', 'DEP-CHANGED'])(
    'AC1: stale %s on a file the branch changed → a problem line naming it, exit 1',
    async (kind) => {
      const dir = await makeRepo({ stale: `scripts: ${kind} packages/dev/src/a.ts\n` });
      await commit(dir, { 'packages/dev/src/a.ts': 'export const a = 2;\n', 'docs/notes/n.md': 'n\n' });
      const r = await run(dir);
      expect(r.code).toBe(1);
      expect(r.out).toContain(kind);
      expect(r.out).toContain('packages/dev/src/a.ts');
      expect(r.out).not.toContain('close-check: ok');
    },
  );

  it('AC1: stale lines about files the branch did not change are ignored', async () => {
    const dir = await makeRepo({
      stale: 'scripts: CHANGED packages/dev/src/other.ts\nscripts: MISSING packages/dev/src/gone.ts\n',
    });
    await commit(dir, { 'packages/dev/src/a.ts': 'export const a = 2;\n', 'docs/notes/n.md': 'n\n' });
    const r = await run(dir);
    expect(r.out).toContain('close-check: ok');
    expect(r.code).toBe(0);
  });

  it('AC1: NEW is a problem only when the new file is in the branch diff (committed or not)', async () => {
    const dir = await makeRepo({ stale: 'cli: NEW packages/dev/src/old.ts\n' });
    await commit(dir, { 'packages/dev/src/a.ts': 'export const a = 2;\n', 'docs/notes/n.md': 'n\n' });
    expect((await run(dir)).code).toBe(0);

    await writeFile(path.join(dir, '.fake-stale'), 'cli: NEW packages/dev/src/fresh.ts\n');
    await commit(dir, { 'packages/dev/src/fresh.ts': 'export const f = 1;\n' });
    const committed = await run(dir);
    expect(committed.code).toBe(1);
    expect(committed.out).toContain('NEW');
    expect(committed.out).toContain('packages/dev/src/fresh.ts');

    await writeFile(path.join(dir, '.fake-stale'), 'cli: NEW packages/dev/src/wip.ts\n');
    await put(dir, 'packages/dev/src/wip.ts', 'export const w = 1;\n'); // uncommitted
    const uncommitted = await run(dir);
    expect(uncommitted.code).toBe(1);
    expect(uncommitted.out).toContain('packages/dev/src/wip.ts');
  });

  it('AC1: shipped content changed and the knowledge index not → a problem; an index change clears it', async () => {
    const dir = await makeRepo();
    await commit(dir, { 'packages/dev/commands/mk-x.md': 'y\n', 'docs/notes/n.md': 'n\n' });
    const r = await run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/knowledge/i);
    expect(r.out).toContain('index');

    await commit(dir, { 'docs/dev/knowledge/index.md': '# index v2\n' });
    const fixed = await run(dir);
    expect(fixed.out).toContain('close-check: ok');
    expect(fixed.code).toBe(0);
  });

  it.each(['agents/tester/mk-tester.md', 'shared/mk-plan/SKILL.md', 'rules/mk-rules.md', 'tech/languages/ts/SKILL.md'])(
    'AC1: shipped folder file %s without an index change → a problem',
    async (rel) => {
      const dir = await makeRepo();
      await commit(dir, { [`packages/dev/${rel}`]: 'z\n', 'docs/notes/n.md': 'n\n' });
      const r = await run(dir);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/knowledge/i);
    },
  );

  it('AC1: `Knowledge: no index change — <reason>` in the open spec status.md accepts shipped content without an index change', async () => {
    const dir = await makeRepo({
      status: '# status\nKnowledge: no index change — wording fix only\n',
    });
    await commit(dir, { 'packages/dev/commands/mk-x.md': 'y\n', 'docs/notes/n.md': 'n\n' });
    const r = await run(dir);
    expect(r.out).toContain('close-check: ok');
    expect(r.code).toBe(0);
  });

  it('AC1: packages/ changed and docs/notes/ not → a notes problem; a notes change or `Notes: none — <reason>` clears it', async () => {
    const dir = await makeRepo();
    await commit(dir, { 'packages/dev/src/a.ts': 'export const a = 2;\n' });
    const r = await run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/notes/i);

    await commit(dir, { 'docs/notes/topics/t.md': 't\n' });
    expect((await run(dir)).code).toBe(0);

    const dir2 = await makeRepo({ status: '# status\nNotes: none — internal refactor\n' });
    await commit(dir2, { 'packages/dev/src/a.ts': 'export const a = 2;\n' });
    const r2 = await run(dir2);
    expect(r2.out).toContain('close-check: ok');
    expect(r2.code).toBe(0);
  });

  it('AC1: several problems → one line each, exit 1', async () => {
    const dir = await makeRepo({ stale: 'scripts: CHANGED packages/dev/src/a.ts\n' });
    await commit(dir, { 'packages/dev/src/a.ts': 'export const a = 2;\n', 'packages/dev/rules/mk-rules.md': 'r\n' });
    const r = await run(dir);
    expect(r.code).toBe(1);
    const lines = r.out.split('\n').filter((l) => l.trim() !== '');
    expect(lines.length).toBeGreaterThanOrEqual(3); // stale + index + notes
    expect(lines.some((l) => /CHANGED/.test(l))).toBe(true);
    expect(lines.some((l) => /index/i.test(l))).toBe(true);
    expect(lines.some((l) => /notes/i.test(l))).toBe(true);
  });

  it('AC1: `--base <ref>` picks the comparison branch (default `dev`)', async () => {
    const dir = await makeRepo();
    await git(dir, ['branch', 'trunk', 'dev']);
    await commit(dir, { 'docs/dev/readme.md': 'doc\n' });
    await git(dir, ['checkout', '-q', 'trunk']);
    await commit(dir, { 'packages/dev/src/a.ts': 'export const a = 3;\n' }); // trunk moved on; feat/x is behind it
    await git(dir, ['checkout', '-q', 'feat/x']);
    // against dev: only docs changed → ok; against trunk (merge base = dev's tip) the same docs change → ok too
    expect((await run(dir)).code).toBe(0);
    expect((await run(dir, ['--base', 'trunk'])).code).toBe(0);
    await commit(dir, { 'packages/dev/src/b.ts': 'export const b = 1;\n' });
    const r = await run(dir, ['--base', 'trunk']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/notes/i);
  });

  it('AC1: the CLI is not built → one clear "run npm run build first" line, exit 1', async () => {
    const dir = await makeRepo({ withCli: false });
    await commit(dir, { 'docs/dev/readme.md': 'doc\n' });
    const r = await run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain('npm run build');
    expect(r.out).not.toContain('close-check: ok');
    expect(r.out.split('\n').filter((l) => /build/.test(l))).toHaveLength(1);
  });

  it('AC7: plan.md lost its table header row → a problem naming plan.md, exit 1', async () => {
    const dir = await makeRepo();
    await commit(dir, { 'docs/dev/plan.md': '# plan\n\nnothing here\n' });
    const r = await run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain('plan.md');
    expect(r.out).not.toContain('close-check: ok');
  });

  it('AC7: a removed plan row is fine while the header stays', async () => {
    const dir = await makeRepo();
    await commit(dir, { 'docs/dev/plan.md': '# plan\n\n| ID | Item | Flow |\n|---|---|---|\n| beta | two | vibe |\n' });
    const r = await run(dir);
    expect(r.out).toContain('close-check: ok');
    expect(r.code).toBe(0);
  });

  it('AC7: plan.md emptied to nothing (header gone, no rows) → a problem', async () => {
    const dir = await makeRepo();
    await commit(dir, { 'docs/dev/plan.md': '' });
    const r = await run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain('plan.md');
  });

  it('AC7: decisions.md with fewer `| D` rows than on the base → a problem naming decisions.md, exit 1', async () => {
    const dir = await makeRepo();
    await commit(dir, {
      'docs/brainstorm/decisions.md':
        '# decisions\n\n| ID | Decision | Date |\n|---|---|---|\n| Dalpha | one | 11-20 |\n| Dbeta | two | 11-21 |\n',
    });
    const r = await run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain('decisions.md');
    expect(r.out).not.toContain('close-check: ok');
  });

  it('AC7: one base `| D` row removed and another added (same count) → a problem naming the missing ID, exit 1', async () => {
    const dir = await makeRepo();
    await commit(dir, {
      'docs/brainstorm/decisions.md':
        '# decisions\n\n| ID | Decision | Date |\n|---|---|---|\n| Dalpha | one | 11-20 |\n| Dgamma | three | 11-22 |\n| Ddelta | four | 11-23 |\n',
    });
    const r = await run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain('decisions.md');
    expect(r.out).toContain('Dbeta');
    expect(r.out).not.toContain('close-check: ok');
  });

  it('AC7: a base `| D` row that is struck through (~~…~~) still counts as present', async () => {
    const dir = await makeRepo();
    await commit(dir, {
      'docs/brainstorm/decisions.md':
        '# decisions\n\n| ID | Decision | Date |\n|---|---|---|\n| Dalpha | ~~one~~ → Ddelta | 11-20 |\n| Dbeta | two | 11-21 |\n| Dgamma | three | 11-22 |\n| Ddelta | four | 11-23 |\n',
    });
    const r = await run(dir);
    expect(r.out).toContain('close-check: ok');
    expect(r.code).toBe(0);
  });

  it('AC7: decisions.md with the same or more `| D` rows is fine (also with an uncommitted edit that shrinks it → problem)', async () => {
    const dir = await makeRepo();
    await commit(dir, {
      'docs/brainstorm/decisions.md':
        '# decisions\n\n| ID | Decision | Date |\n|---|---|---|\n| Dalpha | one | 11-20 |\n| Dbeta | two | 11-21 |\n| Dgamma | three | 11-22 |\n| Ddelta | four | 11-23 |\n',
    });
    expect((await run(dir)).code).toBe(0);
    await put(dir, 'docs/brainstorm/decisions.md', '# decisions\n\n| Dalpha | one | 11-20 |\n');
    const r = await run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain('decisions.md');
  });

  it('AC1: the script is Node built-ins only (no bare package imports)', async () => {
    if (!hasRootFile(SCRIPT)) return expect(hasRootFile(SCRIPT), `${SCRIPT} is missing`).toBe(true);
    const src = await readFile(repoPath(SCRIPT), 'utf8');
    const specs = [...src.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g)].map(
      (m) => m[1] ?? '',
    );
    expect(specs.filter((s) => !s.startsWith('node:') && !s.startsWith('.'))).toEqual([]);
  });
});

describe.skipIf(!PRIVATE)('close check — where it is written down (AC2, AC5)', () => {
  const read = (rel: string): Promise<string> => readFile(repoPath(rel), 'utf8').then((t) => t.replace(/\r\n/g, '\n'));
  const sectionOf = (text: string, heading: RegExp): string => {
    const lines = text.split('\n');
    const start = lines.findIndex((l) => heading.test(l));
    if (start === -1) return '';
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => /^## /.test(l));
    return rest.slice(0, end === -1 ? undefined : end).join('\n');
  };

  it('AC2: CLAUDE.md — the C5 step runs close-check.mjs before the squash and puts its result line in the report', async () => {
    const claude = await read('CLAUDE.md');
    const c5 = claude.split('\n').find((l) => l.includes('**Run (T2):**')) ?? '';
    expect(c5).toContain('node docs/dev/tools/close-check.mjs');
    expect(c5.indexOf('close-check.mjs')).toBeLessThan(c5.indexOf('squash'));
    expect(c5).toMatch(/exit 0|exits 0/);
  });

  it('AC2: the knowledge step skill — "Update (C5)" names close-check.mjs, exit 0 before the squash', async () => {
    const update = sectionOf(await read('docs/dev/steps/knowledge/SKILL.md'), /^## Update/);
    expect(update).toContain('close-check.mjs');
    expect(update).toMatch(/exit 0|exits 0/);
    expect(update).toMatch(/squash/);
  });

  it('AC5: docs/dev/README.md lists the close check and the edit guard', async () => {
    const readme = await read('docs/dev/README.md');
    expect(readme).toContain('close-check.mjs');
    expect(readme).toMatch(/edit guard/i);
  });
});
