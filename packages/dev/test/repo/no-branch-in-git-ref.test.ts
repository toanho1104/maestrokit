import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PACKAGE_ROOT } from '../helpers/repo-root.js';

// A test must not read this repo's history by branch name: a clone of the public copy has other branches and other commits.
const TEST_DIR = path.join(PACKAGE_ROOT, 'test');
const SELF = path.basename(import.meta.url);
const files = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const f = path.join(d, n);
    return statSync(f).isDirectory() ? files(f) : /\.ts$/.test(n) ? [f] : [];
  });
// A branch name used as a git ref: `dev:path`, `main:path`, `origin/dev`, `origin/main`, inside a quoted string.
const BRANCH_REF = /['"`](?:origin\/)?(?:dev|main)(?::[\w./-]|['"`])|origin\/(?:dev|main)\b/;
const GIT_CALL = /\b(?:show|diff|log|rev-parse|cat-file|merge-base|ls-tree)\b/;

describe('tests do not name a branch in a git ref', () => {
  it('no test file under packages/dev/test passes dev / main / origin/dev as a ref to git show, diff or log', () => {
    const bad: string[] = [];
    for (const f of files(TEST_DIR)) {
      if (path.basename(f) === SELF) continue;
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/git/.test(line) && GIT_CALL.test(line) && BRANCH_REF.test(line) && !/'-b'|\binit\b|\bpush\b|\bbranch\b|checkout/.test(line)) bad.push(`${path.relative(TEST_DIR, f)}:${i + 1}`);
      });
    }
    expect(bad, 'use a fixed value, or a commit the test checks for and skips without').toEqual([]);
  });

  it('the pattern catches the forms it is meant to', () => {
    for (const l of ["execa('git', ['show', 'dev:packages/x'])", "git diff origin/dev -- a", "['diff', 'main:a']"]) expect(BRANCH_REF.test(l) && GIT_CALL.test(l), l).toBe(true);
    for (const l of ["git(dir, ['init', '-q', '-b', 'main'])", "['rev-parse', 'HEAD']"]) expect(BRANCH_REF.test(l) && GIT_CALL.test(l) && !/'-b'/.test(l), l).toBe(false);
  });
});
