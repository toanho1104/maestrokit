---
name: mk-test
description: mk-tester's process in /mk-feat — step 3 writes failing tests from every acceptance criterion, step 5 runs verify and reviews the diff against the AC, with F* findings in test-report.md.
kind: role
tier: 1
version: 1.2.0
---

# mk-test

## Step 3 · write tests
Read `requirements.md` and `plan.md` (Files, Interfaces, Errors and states) only — never code that does not exist yet.
- Per AC pick the level: **unit** (pure logic, hooks via `renderHook`) · **component** (render, query by role or text, press, assert what the user sees) · mock only at the edges (network, native modules, storage).
- Edge cases from the BR: empty, invalid, error, loading, no permission, iOS/Android branches.
- Put tests where `structure.md` says (default: next to the code, `<name>.test.ts(x)`). Name: `it('AC3: shows an error when …')`.
- Run them (the project's test script with the file paths, `tail -n 15`): each must fail because the feature is missing, not because of a typo or a broken import of existing code.
- `test-report.md` §Written: table `AC | test file › name | level`, plus mocks and fixtures added. Every AC has a row.

## Step 5 · verify and review
1. `npx maestrokit verify` — one line per step (typecheck, lint, test) and one line per new error. Failures in the step-0 baseline show as `N pre-existing (ignored)`: they are not findings.
2. `git diff <base> --stat`, then the diff of the app code.
3. Check: every AC's test passes · no test edited, skipped or weakened since step 3 (`git diff <base> -- <test files>`) · no `@ts-ignore`, `eslint-disable`, `any`, `.only`, `.skip` · unhandled paths (errors, empty data, double press, slow network) · files outside the plan · hard-coded colors or sizes where the project uses theme tokens.
4. Try to disprove each finding before you write it.
5. `test-report.md` §Verify (round n):
```
Verdict: PASS | FAIL
| Cmd | Exit | Note |
- F1 [BREAK|COST|ROT] <file:line> — <what> · evidence: <cmd/output> · AC<n>
```
BREAK = wrong behavior or an AC fails (FAIL) · COST = a real risk to fix now (FAIL) · ROT = a smell, note only (PASS allowed).

Fix rounds: you get a new message; re-check only the `F*` items and run verify once.
