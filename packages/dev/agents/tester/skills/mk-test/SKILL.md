---
name: mk-test
description: mk-tester's process in /mk-feat and /mk-fix — step 3 writes failing tests from every acceptance criterion, step 5 runs verify and reviews the diff against the AC, with F* findings in test-report.md.
kind: role
tier: 1
version: 1.9.1
---

# mk-test

## Step 3 · write tests
Read `requirements.md` and `plan.md` (Files, Interfaces, Errors and states, UI) only — never code that does not exist yet.
- Per AC pick the level: **unit** (pure logic) · **component / widget** (render, find by role or text, tap, assert what the user sees) · mock only at the edges (network, native modules, storage). Stack details (helpers, file names, suppressions to avoid): the project's testing skill.
- **At least 1, at most 7 test cases per AC.** One case = one `it` / `test`, or one row of an `it.each` / `test.each` table (or one test function of the project's framework). Order: the main path, then the edge cases the BR names, then other edges (empty, invalid, error, loading, no permission, platform branches) only while under the limit.
- A `## UI` in `plan.md` → at least one case per state it names (loading, empty, error, success), inside the limit of 7 per AC.
- Put tests where `structure.md` says (default: the testing skill's convention). Name: `it('AC3: shows an error when …')`.
- Run them (the project's test script with the file paths, `tail -n 15`): each must fail because the feature is missing, not because of a typo or a broken import of existing code.
- `test-report.md` §Written: table `AC | test file › name | level | cases`, total cases on the run line, plus mocks and fixtures added. Every AC has a row.

## Step 5 · verify and review
1. `npx maestrokit verify` — one line per step (typecheck, lint, test) and one line per new error. Failures in the step-0 baseline show as `N pre-existing (ignored)`: they are not findings.
2. `git diff <base> --stat`, then the diff of the app code.
3. Check: every AC's test passes · no test edited, skipped or weakened since step 3 (`git diff <base> -- <test files>`) · no type or lint suppressions, no focused or skipped tests (the testing skill lists them) · the users listed under Risks in `plan.md` still pass their related tests · unhandled paths (errors, empty data, double press, slow network) · files outside the plan · hard-coded colors or sizes where the project uses theme tokens.
   With a `## UI` in `plan.md`: every state it names has a passing test or a manual-check line in the report · a raw colour / size / spacing value outside the tokens in a changed UI file is a COST finding.
   Only when the diff touches a component listed in `Components:` of `design-system.md`, the theme / token file or the gallery screen: each such component has a test per variant / state the plan names · the gallery renders.
4. Try to disprove each finding before you write it.
5. `test-report.md` §Verify (round n):
```
Verdict: PASS | FAIL
| Cmd | Exit | Note |
- F1 [BREAK|COST|ROT] <file:line> — <what> · evidence: <cmd/output> · AC<n>
```
BREAK = wrong behavior or an AC fails (FAIL) · COST = a real risk to fix now (FAIL) · ROT = a smell, note only (PASS allowed).

Re-check after a fix: read §Verify, re-check only the `F*` items the message names, run verify once.

## Fix flow (/mk-fix)
- **Step 2 · reproduce:** read `bug.md` (Steps to reproduce, ACs) and only the code you need to call it. Write failing tests that reproduce the bug from each AC, at most 7 test cases per AC, the same way as step 3; each must fail because of the bug. A test cannot reproduce an AC (look of the UI, device only, timing) → no fake test: write `NOT-REPRODUCIBLE-BY-TEST: <AC> — <reason>` in §Written and return. §Written as in step 3.
- **Step 5 · check:** as step 5 above, with `bug.md` `## Fix` and `## Risks` in place of `plan.md`: the reproduction tests are green, the related tests of the users under Risks pass, verify has no new failure, the diff stays inside `## Fix`.
