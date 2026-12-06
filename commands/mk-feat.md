---
description: Build one feature with the maestrokit flow — the main agent does every role (clarify, plan, code, knowledge), one independent mk-tester writes the tests first and checks the result. Two approval gates. Slower and more thorough than /mk-feat-notest.
argument-hint: <feature description>
---

Input: `$ARGUMENTS`. No description → take the first open line of `.maestrokit/backlog.md` whose `after:` is `none` or built (`- [x]`); no backlog or none open → ask what to build. The flow rules in `.claude/rules/mk-rules.md` load when the flow touches `.maestrokit/specs/`; they apply until this flow ends. Spec folder: `.maestrokit/specs/<YYYY-MM-DD>-<slug>/` (`<spec>` below).

## 0 · Start
- An unfinished flow in `.maestrokit/specs/*/status.md` → ask once: **continue** it or **start new** (new marks the old one `paused`).
- New flow: create `<spec>/status.md` first (template below), before the other checks — that loads the rules.
- Uncommitted changes that are not this flow's → mention them; ask whether to continue.
- Run `npx maestrokit verify --save-baseline` once: it records the typecheck, lint and test failures the code already has, so later `verify` runs fail only on new ones. It is reused without running when the commit and the tree did not change; delete `.maestrokit/verify-baseline.json` to record it again. A step it reports `no command` → propose one from the project's manifest, Makefile or CI config (or `{ skip: <reason> }`), ask once in the step-0 message, write it to `.maestrokit/config.yml` `commands:`, then delete `.maestrokit/verify-baseline.json` and run `--save-baseline` again; never ask again for a step that has one.
- Then run the steps without stopping until gate ①.

## Steps
| # | Who | Does | Writes | Skill |
|---|---|---|---|---|
| 1 | main · Analyst | Clarify the request | `requirements.md` (≤ 60 lines) | `mk-clarify` |
| ◆① | developer | approve requirements | status | — |
| 2 | main · Architect | Design + tasks (+ structure item on the first flow, test-setup check) | `plan.md` (≤ 80 lines) | `mk-plan` |
| ◆② | developer | approve plan, new dependencies, structure | status | — |
| 3 | **mk-tester · Tester** | Tests from every AC; they fail now | test files, `test-report.md` §Written | `mk-test` |
| 4 | main · Developer | Code task by task until green; never touches tests | code, status | `mk-implement` + stack skills |
| 5 | **mk-tester · Tester** | Verify + review the diff against the AC | `test-report.md` §Verify | `mk-test` |
| — | main · Developer | FAIL → fix `F*` → step 5 again; max **2 rounds**, then ask: guidance / park / stop | — | `mk-implement` |
| 6 | main · Knowledge keeper | Update the knowledge tree for what changed | `.maestrokit/knowledge/` | `mk-knowledge` |
| 7 | main · Lead | Report + suggested commit. **Never commit** | status | — |

- **Roles:** the main agent plays every role except the tester; gate and report messages start with the role name (`Architect — plan ready`, `Lead — report`).
- **Gates** (◆): show 3–5 lines of what was decided, open `NEEDS-CONFIRMATION` items, options with a recommendation. Gate ① lists every AC in one short line; gate ② shows the Risks users of changed exports. Write the answer into the spec file at once and mark the gate `done` — never ask it again.
- **Fresh context:** at gate ② with ≥ 5 tasks, suggest `/clear` and then `/mk-feat` again — the flow continues from `Next:` with a clean context for the code.
- **`Next:` line:** after every step, update `Next: <step> — <what> — read: <skill, files>` in `status.md`. When resuming (new session, `/clear`, compaction), read `status.md` first and follow its `Next:` line.
- **Tester:** start a fresh `mk-tester` for step 3 and for step 5 round 1; it reads `test-report.md` first. After a fix, re-run verify and the related tests (`test_related`) of the `F*` items yourself and note the result in `status.md`. At the first tester start, read `testerModel` from `.maestrokit/config.yml` once and write `Tester model: <value>` in `status.md`; later starts and resumed sessions use that line. An alias (`sonnet`, `opus`, `haiku`, `fable`) → pass it as the `model` of the Agent call; `inherit`, no value, a full model ID or an agent tool without a model option → start it without a model (for a full model ID, note in `status.md` that it was not used).
  Start a fresh tester again only for findings that need judgement (COST/ROT), with the `F*` items in its message.
  Message: `Step: 3|5 · Spec: <spec> · Base: <sha> · Task: <one line>`. Pass paths, never summaries; use only its return (status, paths, ≤ 5 lines).
- **No test setup** (gate ② answer "no tests") → steps 3 and 5 become `skipped`; continue as `/mk-feat-notest`.
- **Wrong command or several features** (step 1, `mk-clarify` §Route first): a bug → recommend `/mk-fix`, switch (this spec is deleted) or keep; several features → `.maestrokit/backlog.md`, this flow builds the first one.
- **Read each step's skill:** for every step you (the main agent) run, read its skill file `.maestrokit/steps/<skill>/SKILL.md` (the Skill column) before the step, in every new session and after a compaction — a small task does not skip it (step 2 holds the structure item and the library choices).
- **Stack skills** (installed skills not prefixed `mk-`): step 4 reads the core ones whenever the task edits app code (not the testing skill `*-testing` — that one is the tester's); task skills only when the task touches them — on demand.
- **Closed flow:** between gates, start the next step as soon as the previous one returns; mark a step `in-progress` before it and `done` / `waiting-gate` after. A developer message mid-flow: stop → mark `paused`; question → answer briefly from the spec files; new request → `## Follow-ups`, handled after the flow.
- **Verify** = `npx maestrokit verify` (the project's `typecheck`, `lint`, `test` commands from `.maestrokit/config.yml` or its scripts, one line per error; failures already in the step-0 baseline show as `N pre-existing (ignored)`; `--json` when you need exact fields).

## Report (step 7)
Result · AC table (AC → test → pass) · commands run with exit codes · anything not run → first line `⚠ NOT VERIFIED: <what>` · concerns · follow-ups (pre-existing failures: one line with their counts per step, once — never fixed by this flow) · a suggested Conventional Commit (`feat(<scope>): …`) for the developer to run. With `.maestrokit/backlog.md`: tick the built line (`- [x]`) and end with "Next: <feature> — type `/mk-feat` to start it" for the next open line. `.maestrokit/` is never part of it. Then delete `<spec>` unless `.maestrokit/config.yml` `keepSpecs` keeps it; the knowledge tree holds what matters.

## status.md template
```
# <spec id> · /mk-feat
Input: <request> · Base: <sha>
Tester model: —
Next: <step> — <what> — read: <skill, files>
| Step | Status | Notes |
|---|---|---|
| 1 clarify | todo | |
| G1 requirements | todo | |
| 2 plan | todo | |
| G2 plan | todo | |
| 3 tests | todo | |
| 4 implement | todo | T1… |
| 5 verify | todo | round 1/2 |
| 6 knowledge | todo | |
| 7 report | todo | |
## Knowledge notes
## Follow-ups
```
Statuses: `todo · in-progress · done · waiting-gate · failed · blocked · paused · skipped`.
