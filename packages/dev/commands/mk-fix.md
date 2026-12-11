---
description: Fix one bug with the maestrokit flow — an independent mk-tester reproduces it with a failing test, the main agent finds the root cause, you approve the cause and the fix (one gate), then the fix is checked independently. Slower and more thorough than /mk-fix-fast.
disable-model-invocation: true
argument-hint: <bug description>
---

Input: `$ARGUMENTS`. The flow rules in `.claude/rules/mk-rules.md` load when the flow touches `.maestrokit/specs/`; they apply until this flow ends. Spec folder: `.maestrokit/specs/<YYYY-MM-DD>-fix-<slug>/` (`<spec>` below).

## 0 · Start (Lead)
- An unfinished flow in `.maestrokit/specs/*/status.md` → ask once: **continue** it or **start new** (new marks the old one `paused`).
- New flow: create `<spec>/status.md` first (template below), before the other checks — that loads the rules.
- Uncommitted changes that are not this flow's → mention them; ask whether to continue.
- Run `npx maestrokit verify --save-baseline` once (reused when the commit and the tree did not change). A step it reports `no command` → propose one from the project's manifest, Makefile or CI config (or `{ skip: <reason> }`), ask once in the step-0 message, write it to `.maestrokit/config.yml` `commands:`, then delete `.maestrokit/verify-baseline.json` and run `--save-baseline` again; never ask again for a step that has one. Look up the bug's module in the knowledge tree (`mk-knowledge`) and run `npx maestrokit stale <module>`.

## Steps
| # | Who | Does | Writes | Skill |
|---|---|---|---|---|
| 1 | main · Analyst | Describe the bug: symptom, steps, expected vs actual, related rules, ACs; missing info → ask | `bug.md` (≤ 60 lines) | `mk-debug` |
| 2 | **mk-tester · Tester** | Failing tests that reproduce the bug from the ACs of `bug.md` | test files, `test-report.md` §Written | `mk-test` |
| 3 | main · Debugger | Root cause, smallest fix, users of changed exports | `bug.md` `## Cause`, `## Fix` | `mk-debug` |
| ◆ | developer | approve the cause and the fix (and the manual check steps, if any) | status | — |
| 4 | main · Developer | Fix within the approved scope until the tests pass; never touches tests | code, status | `mk-implement` + stack skills |
| 5 | **mk-tester · Tester** | Reproduction green, related tests, verify, diff against `bug.md` | `test-report.md` §Verify | `mk-test` |
| — | main · Developer | FAIL → fix `F*` → step 5 again; max **2 rounds**, then ask: guidance / park / stop | — | `mk-implement` |
| 6 | main · Knowledge keeper | Update notes only when behavior or a business rule changed; fix a note that was wrong | `.maestrokit/knowledge/` | `mk-knowledge` |
| 7 | main · Lead | Report + suggested commit. **Never commit** | status | — |

- **Roles:** the main agent plays every role except the tester; gate and report messages start with the role name (`Debugger — cause found`).
- **Gate** (◆, the only one): show the cause, the fix (files, change), the users of changed exports, the manual check steps, open `NEEDS-CONFIRMATION` items, options with a recommendation. Write the answer into `bug.md` at once and mark the gate `done` — never ask it again.
- **New behavior** (step 1, `mk-debug`): new behavior → recommend `/mk-feat`, switch (this spec is deleted) or keep fixing.
- **Not a bug or too big:** when the Debugger finds that the request is new behavior, or the fix is bigger than a bug fix (new module, new dependency, > ~5 files), the Debugger says so at the gate and recommends `/mk-feat`; the developer decides.
- **Untestable bug** (look of the UI, device only, timing): the tester writes no fake test; it writes `NOT-REPRODUCIBLE-BY-TEST: <AC> — <reason>` and returns; the Analyst adds manual check steps to `bug.md`, and the gate and the report show them.
- **`Next:` line:** after every step, update `Next: <step> — <what> — read: <skill, files>` in `status.md`. When resuming (new session, `/clear`, compaction), read `status.md` first and follow its `Next:` line.
- **Tester:** as in `mk-feat.md`, but start one `mk-tester` at step 2 (`Tester id: <id>` in `status.md`) and send step 5 to that same tester (`SendMessage` to the id); no id or context too large → a fresh `mk-tester` (reads `bug.md`, `test-report.md` first). At most 7 test cases per AC. After a fix, re-run verify and the related tests (`test_related`) of the `F*` items yourself; note the result in `status.md`. `testerModel` and the `Tester model:` line as in `mk-feat.md`.
  Message: `Step: 2|5 · Spec: <spec> · Base: <sha> · Task: <one line>`. Pass paths, never summaries; use only its return (status, paths, ≤ 5 lines).
- **No test setup** → steps 2 and 5 become `skipped`; continue as `/mk-fix-fast`.
- **Read each step's skill:** for every step you (the main agent) run, read its skill file `.maestrokit/steps/<skill>/SKILL.md` (the Skill column) before the step, in every new session and after a compaction. Step 4 reads the core stack skills (installed, not prefixed `mk-`) when it edits app code.
- **Closed flow:** start the next step as soon as the previous one returns; mark a step `in-progress` before it and `done` / `waiting-gate` after. A developer message mid-flow: stop → mark `paused`; question → answer briefly from the spec files; new request → `## Follow-ups`, handled after the flow.
- **Verify** = `npx maestrokit verify` (one line per error; failures already in the step-0 baseline show as `N pre-existing (ignored)`).

## Report (step 7)
First line, when any AC was not reproduced by a test: `⚠ NOT VERIFIED: manual check — <steps>` (the developer runs them in the real environment). Then: cause and fix (≤ 3 lines) · AC table (AC → test → pass) · commands run with exit codes · concerns · follow-ups (pre-existing failures: counts per step, once) · a suggested Conventional Commit (`fix(<scope>): …`) for the developer to run. `.maestrokit/` is never part of it. Then delete `<spec>` unless `.maestrokit/config.yml` `keepSpecs` keeps it.

## status.md template
```
# <spec id> · /mk-fix
Input: <bug> · Base: <sha>
Tester model: —
Tester id: —
Next: <step> — <what> — read: <skill, files>
| Step | Status | Notes |
|---|---|---|
| 1 describe | todo | |
| 2 reproduce | todo | |
| 3 cause + fix | todo | |
| G approve | todo | |
| 4 fix | todo | T1… |
| 5 verify | todo | round 1/2 |
| 6 knowledge | todo | |
| 7 report | todo | |
## Knowledge notes
## Follow-ups
```
Statuses: `todo · in-progress · done · waiting-gate · failed · blocked · paused · skipped`.
