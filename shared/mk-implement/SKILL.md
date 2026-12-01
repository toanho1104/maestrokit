---
name: mk-implement
description: Step 4 of /mk-feat (and its fix rounds) — code the approved plan task by task until mk-tester's tests pass, with self-review and fresh evidence; never touch tests.
kind: role
tier: 1
version: 1.4.0
---

# mk-implement

## Before the first task
Read the stack's core skills once: every name in `.maestrokit/stack.yaml` `core_skills` (and the variant's `extra_core_skills`) → `.claude/skills/<name>/SKILL.md`, except the testing skill (`rn-testing`, `flutter-testing` — the tester's). Their rules and Quick checks apply to every task.

## Per task (in plan order)
1. Read the task, the interfaces in `plan.md` and the tests that cover its AC (`test-report.md` §Written maps AC → test; read test names first, whole tests only when they fail). Read only the code files the task names.
2. Run those tests first: they must fail for the right reason (red).
3. Write the smallest code that makes them pass, in the files the plan names (R3). Follow the stack core skills you read.
4. Run them again (green): the project's test script with the file paths, output through `tail -n 15`.
5. Self-review `git diff`: in scope (R1)? right place (R3) — `npx maestrokit check-structure` reports no miss? reused what exists? errors and empty states handled? iOS and Android? Would a test still pass if the main line were broken? Fix what you find.
6. Mark the task in `status.md` with the command, its exit code and one output line.

## After the last task
Verify: `npx maestrokit verify` — runs the project's `typecheck`, `lint` and `test` scripts (fallback: `.maestrokit/stack.yaml` `commands`) and prints one line per step and one line per new error. Failures saved in the step-0 baseline show as `N pre-existing (ignored)` and do not fail the step: never fix pre-existing failures, list them once in the report's follow-ups. Then step 5 (`mk-tester`).

## Fix rounds
Fix exactly the `F*` items in `test-report.md` §Verify, nothing else; note `F1 fixed — <how>` in `status.md`. At most 2 rounds, then ask the developer.

## Never
Edit, delete, skip or weaken a test; add `@ts-ignore`, `eslint-disable`, `any`, `.only`, `.skip` (R4). A test you think is wrong → `TEST-DISPUTE: <test> — <reason>` in `status.md` and ask.
A failure that this change did not cause → record it under `## Follow-ups`, do not fix it.
Stuck after two real attempts → `BLOCKED: <what>` with evidence; ask, do not improvise.
