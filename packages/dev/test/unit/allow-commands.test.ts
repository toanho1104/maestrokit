import { afterEach, describe, expect, it } from 'vitest';
import { alwaysAllow, allowPrefixes, allowRules, prefixOf } from '@maestrokit/core/claude-settings.js';
import { CODEX_RULES_PATH } from '@maestrokit/core/codex.js';
import { computeInstallSet } from '@maestrokit/core/install-set.js';
import { makeTempDir, removeDir, REPO_ROOT } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// stack-free core — allowed commands come from config.yml `commands` and package.json scripts, not the stack profile
// (BR3, AC5).

const ALWAYS = ['npx maestrokit', 'git status', 'git diff', 'git log', 'git show', 'git ls-files', 'git hash-object', 'git rev-parse', 'tail', 'grep'];
const GO = { lint: 'golangci-lint run', test: 'go test ./...', install: 'go get {pkg}', install_dev: 'go install {pkg}' };
const UNSAFE = /\b(install|add|get|build|publish)\b/;

/** always first, then the rest in any order */
function split(prefixes: readonly string[]): { always: string[]; rest: string[] } {
  return { always: prefixes.slice(0, ALWAYS.length), rest: [...prefixes.slice(ALWAYS.length)].sort() };
}

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

describe('prefixOf', () => {
  it.each([
    ['npx jest --findRelatedTests {files}', 'npx jest'],
    ['tsc --noEmit && eslint .', null],
  ])('AC5: prefixOf(%j) → %j', (command, expected) => {
    expect(prefixOf(command)).toBe(expected);
  });
});

describe('allowPrefixes / allowRules (BR3)', () => {
  it('AC5: config commands → always + the first words of lint and test', () => {
    expect(split(allowPrefixes({ lint: GO.lint, test: GO.test }, [], 'npm', maestrokit.name))).toEqual({
      always: ALWAYS,
      rest: ['go test', 'golangci-lint run'],
    });
  });

  it('AC5: install / install_dev commands and build or publish scripts are never allowed', () => {
    const prefixes = allowPrefixes(GO, ['build', 'publish', 'test'], 'npm', maestrokit.name);
    expect(prefixes.filter((p) => UNSAFE.test(p))).toEqual([]);
    // a flag right after the tool name would leave one word (`pnpm`, `python`, `npx`, `sh`): that allows the whole tool,
    // publish and install included → no rule
    const oneWord = { typecheck: 'npx --no-install tsc', lint: 'python -m ruff check', test: 'pnpm -r test', format: 'sh -c "dart format {files}"' };
    expect(allowPrefixes(oneWord, [], 'pnpm', maestrokit.name)).toEqual(ALWAYS);
  });

  it('AC5: package.json typecheck/lint/test scripts → `<manager> run <name>` (+ `npm test` with npm)', () => {
    expect(split(allowPrefixes({}, ['typecheck', 'lint', 'test', 'build'], 'npm', maestrokit.name)).rest).toEqual(
      ['npm run lint', 'npm run test', 'npm run typecheck', 'npm test'].sort(),
    );
  });

  it('AC5: allowRules gives the same list in Bash(<prefix>:*) form, always rules first', () => {
    const rules = allowRules({ lint: GO.lint, test: GO.test }, [], 'npm', maestrokit.name);
    expect(rules.slice(0, alwaysAllow(maestrokit.name).length)).toEqual([...alwaysAllow(maestrokit.name)]);
    expect([...rules.slice(alwaysAllow(maestrokit.name).length)].sort()).toEqual(['Bash(go test:*)', 'Bash(golangci-lint run:*)']);
  });
});

describe('computeInstallSet — commands → Claude settings and Codex rules', () => {
  it('AC5: the Claude allow list and the Codex rules file both come from the commands, install left out', async () => {
    const dir = await makeTempDir('mk-allow-');
    cleanup.push(dir);
    const set = await computeInstallSet(dir, REPO_ROOT, maestrokit.name, ['claude', 'codex'], [], GO);
    expect([...set.allow.slice(alwaysAllow(maestrokit.name).length)].sort()).toEqual(['Bash(go test:*)', 'Bash(golangci-lint run:*)']);
    const codex = set.files.find((f) => f.path === CODEX_RULES_PATH)?.text ?? '';
    expect(codex).toContain('prefix_rule(pattern=["go", "test"], decision="allow")');
    expect(codex).toContain('prefix_rule(pattern=["golangci-lint", "run"], decision="allow")');
    expect(codex).not.toMatch(/"(get|install)"/);
  });
});
