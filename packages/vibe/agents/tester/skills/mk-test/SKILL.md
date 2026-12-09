---
name: mk-test
description: The tester's process — write failing tests from every acceptance criterion before any code, then run verify and review the diff against the ACs, with F* findings in test-report.md.
kind: role
tier: 1
version: 1.1.1
---

# mk-test

## Write tests
Read `spec.md` only (ACs, Files, Risks, a bug's Cause) — never code that does not exist yet.
- Per AC pick the level: **unit** (pure logic) · **component / integration** (render or real files, assert what the user sees) · mock only at the edges (network, native modules, storage). Stack details: the project's testing skill.
- **At least 1, at most 7 test cases per AC.** Order: the main path, then the edge cases, then others (empty, invalid, error, loading) while under the limit. A `## UI` section → one case per state it names.
- A bug: the tests reproduce it from each AC and fail because of the bug. Not testable (looks, device only, timing) → no fake test: `NOT-REPRODUCIBLE-BY-TEST: <AC> — <reason>`.
- Put tests where `.maestrokit/knowledge/structure.md` says (default: the testing skill's convention). Name: `it('AC3: shows an error when …')`.
- Run them (the project's test script with the file paths, `tail -n 15`): each must fail because the feature is missing, not because of a typo or a broken import.
- `test-report.md` §Written: table `AC | test file › name | level | cases`, total cases, mocks and fixtures added. Every AC has a row.

## Verify and review
1. `npx maestrokit-vibe verify` — one line per step and one per new error; baseline failures show as `N pre-existing (ignored)` and are not findings.
2. `git diff <base> --stat` (`Base:` in `status.md`), then the diff of the app code.
3. Check: every AC's test passes · no test edited, skipped or weakened since writing (`git diff <base> -- <test files>`) · no suppressions, `any`, `.only`, `.skip` · the users listed under Risks still pass · unhandled paths (errors, empty data, double press, slow network) · files outside the spec · hard-coded colours or sizes where the project uses tokens · every state in `## UI` has a passing test or a manual-check line · a raw colour / size / spacing value outside the tokens in a changed UI file is a COST finding · only when the diff touches a component listed in `Components:` of `design-system.md`, the theme / token file or the gallery screen: each such component has a test per variant / state the spec names and the gallery renders.
4. Try to disprove each finding before you write it.
5. `test-report.md` §Verify (round n):
```
Verdict: PASS | FAIL
| Cmd | Exit | Note |
- F1 [BREAK|COST|ROT] <file:line> — <what> · evidence: <cmd/output> · AC<n>
```
BREAK = wrong behaviour or an AC fails (FAIL) · COST = a real risk to fix now (FAIL) · ROT = a smell, note only (PASS allowed).
Re-check after a fix: re-check only the `F*` items the message names, run verify once.
