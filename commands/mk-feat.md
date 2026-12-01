---
description: Build one feature with the maestrokit flow — the main agent does every role (clarify, plan, code, knowledge), one independent mk-tester writes the tests first and checks the result. Two approval gates. Slower and more thorough than /mk-feat-notest.
argument-hint: <feature description>
---

Input: `$ARGUMENTS`. Read `.claude/skills/mk-rules/SKILL.md` first; its rules apply until this flow ends. Spec folder: `.maestrokit/specs/<YYYY-MM-DD>-<slug>/` (`<spec>` below).

## 0 · Start
- An unfinished flow in `.maestrokit/specs/*/status.md` → ask once: **continue** it or **start new** (new marks the old one `paused`).
- Uncommitted changes that are not this flow's → mention them; ask whether to continue.
- Run `npx maestrokit verify --save-baseline` once: it records the typecheck, lint and test failures the code already has, so later `verify` runs fail only on new ones.
- Create `<spec>/status.md` (template below). Then run the steps without stopping until gate ①.

## Steps
| # | Who | Does | Writes | Skill |
|---|---|---|---|---|
| 1 | main | Clarify the request | `requirements.md` (≤ 60 lines) | `mk-clarify` |
| ◆① | developer | approve requirements | status | — |
| 2 | main | Design + tasks (+ structure item on the first flow, test-setup check) | `plan.md` (≤ 80 lines) | `mk-plan` |
| ◆② | developer | approve plan, new dependencies, structure | status | — |
| 3 | **mk-tester** | Tests from every AC; they fail now | test files, `test-report.md` §Written | `mk-test` |
| 4 | main | Code task by task until green; never touches tests | code, status | `mk-implement` + stack skills |
| 5 | **mk-tester** | Verify + review the diff against the AC | `test-report.md` §Verify | `mk-test` |
| — | main | FAIL → fix `F*` → step 5 again; max **2 rounds**, then ask: guidance / park / stop | — | `mk-implement` |
| 6 | main | Update the knowledge tree for what changed | `.maestrokit/knowledge/` | `mk-knowledge` |
| 7 | main | Report + suggested commit. **Never commit** | status | — |

- **Gates** (◆): show 3–5 lines of what was decided, open `NEEDS-CONFIRMATION` items, options with a recommendation. Write the answer into the spec file at once and mark the gate `done` — never ask it again.
- **One tester per flow (D232):** start `mk-tester` once at step 3 and write its agent id in `status.md` (`Tester: <id>`). Step 5, every fix round and every re-check **message that same tester** — never start a second one. Only when the id is gone (new session, compaction, the agent failed) start a new one; it reads `test-report.md` first.
  Message: `Step: 3|5 · Spec: <spec> · Base: <sha> · Task: <one line>`. Pass paths, never summaries; use only its return (status, paths, ≤ 5 lines).
- **No test setup** (gate ② answer "no tests") → steps 3 and 5 become `skipped`; continue as `/mk-feat-notest`.
- **Read each step's skill:** for every step you (the main agent) run, read its skill file `.claude/skills/<skill>/SKILL.md` (the Skill column) before the step, once per flow — a small task does not skip it (step 2 holds the structure item and the library choices).
- **Stack skills:** step 4 reads the stack's `core_skills` listed in `.maestrokit/stack.yaml` whenever the task edits app code (not the testing skill — that one is the tester's); task skills (e.g. `eas`, `expo-upgrade`) only when the task touches them — on demand.
- **Closed flow:** between gates, start the next step as soon as the previous one returns; mark a step `in-progress` before it and `done` / `waiting-gate` after. A developer message mid-flow: stop → mark `paused`; question → answer briefly from the spec files; new request → `## Follow-ups`, handled after the flow.
- **Verify** = `npx maestrokit verify` (the project's `typecheck`, `lint`, `test` scripts, one line per error; failures already in the step-0 baseline show as `N pre-existing (ignored)`; `--json` when you need exact fields).

## Report (step 7)
Result · AC table (AC → test → pass) · commands run with exit codes · anything not run → first line `⚠ NOT VERIFIED: <what>` · concerns · follow-ups (pre-existing failures: one line with their counts per step, once — never fixed by this flow) · a suggested Conventional Commit (`feat(<scope>): …`) for the developer to run. `.maestrokit/` is never part of it. Then delete `<spec>` unless `.maestrokit/config.yml` `keepSpecs` keeps it; the knowledge tree holds what matters.

## status.md template
```
# <spec id> · /mk-feat
Input: <request> · Base: <sha> · Tester: <agent id>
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
## Follow-ups
```
Statuses: `todo · in-progress · done · waiting-gate · failed · blocked · paused · skipped`.
