---
name: mk-implement
description: Step 4 of /mk-feat and /mk-fix (and their fix rounds) — code the approved plan task by task until mk-tester's tests pass, with self-review and fresh evidence; never touch tests.
kind: role
tier: 1
version: 1.9.1
---

# mk-implement

"The developer" is the human; "you" are the main agent in the Developer role.

In `/mk-fix` the tasks, files and risks come from `bug.md` `## Fix` and `## Risks` (no `plan.md`); stay inside them.

## Before the first task
Read the stack's core skills once: every installed skill not prefixed `mk-` whose name ends in `-core` → `<name>/SKILL.md` in the skills folder of the agent you run in (`.claude/skills/`, `.agents/skills/` or `.cursor/skills/`) (not the testing skill `*-testing` — the tester's). Their rules and Quick checks apply to every task.

No `test-report.md` (a fast flow): the ACs come from the requirements (`/mk-fix`: `bug.md`) or the plan; run `npx maestrokit verify` and the existing tests.

## Per task (in plan order)
1. Read the task, the interfaces in `plan.md` (and its `## UI` when present) and the tests that cover its AC (`test-report.md` §Written maps AC → test; read test names first, whole tests only when they fail). Read only the code files the task names.
2. Run those tests first: they must fail for the right reason (red).
3. Write the smallest code that makes them pass, in the files the plan names (R3). Follow the stack core skills you read.
4. Run them again (green): the project's test script with the file paths, output through `tail -n 15`.
5. Self-review `git diff`: in scope (R1)? right place (R3) — `npx maestrokit check-structure` reports no miss? reused what exists? errors and empty states handled? matches `## UI` (layout, reused components, tokens)? Would a test still pass if the main line were broken? Fix what you find.
   Then run `.maestrokit/config.yml` `commands.test_related` with the changed files and the files of the users listed under Risks in `plan.md` (output through `tail -n 15`).
6. Mark the task in `status.md` with the command, its exit code and one output line, and add 1–2 lines to `## Knowledge notes` (what changed where: new export, rule or flow) — step 6 writes the tree from them.

## After the last task
Verify: `npx maestrokit verify` — runs `.maestrokit/config.yml` `commands` (else the project's `typecheck`, `lint` and `test` scripts) and prints one line per step and one line per new error. Failures saved in the step-0 baseline show as `N pre-existing (ignored)` and do not fail the step: never fix pre-existing failures, list them once in the report's follow-ups. Then step 5 (`mk-tester`).

## Fix rounds
Fix exactly the `F*` items in `test-report.md` §Verify, nothing else; note `F1 fixed — <how>` in `status.md`. At most 2 rounds, then ask the developer.

## Never
Edit, delete, skip or weaken a test; add `@ts-ignore`, `eslint-disable`, `any`, `.only`, `.skip` (R4). A test you think is wrong → `TEST-DISPUTE: <test> — <reason>` in `status.md` and ask.
A failure that this change did not cause → record it under `## Follow-ups`, do not fix it.
Stuck after two real attempts → `BLOCKED: <what>` with evidence; ask, do not improvise.
