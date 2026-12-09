---
name: mk-implement
description: The developer's process — code the ready spec.md task by task until the tester's tests are green, with self-review and fresh evidence; fix rounds for F* findings; never touch tests.
kind: role
tier: 1
version: 1.0.0
---

# mk-implement

Tasks, files and risks come from `spec.md` (`## Tasks`, `## Files`, `## Risks`). Stay inside them.

## Per task, in spec order
1. Read the task and the tests that cover its ACs (`test-report.md` maps AC → test). Read only the code files the task names.
2. Run the task's tests first — they must fail for the right reason.
3. Write the smallest code that makes them pass, in the files the spec names. Reuse what exists: `npx maestrokit-vibe where <name>`. Follow the project's stack skills.
4. Run the task's tests again (the project's test script with the file paths, `tail -n 15`): green.
5. Self-review `git diff`: in scope? right place (`npx maestrokit-vibe check-structure` reports no miss)? errors, empty states and a `## UI` section handled? Would a test still pass if the main line were broken? Fix what you find; then run the related tests of the changed files.
6. Mark the task in `status.md` with the command, exit code and 1 output line; add 1–2 lines under `## Knowledge notes` (what changed where) — the assistant writes the tree from them.

## After the last task
`npx maestrokit-vibe verify` — one line per step and one per new error. Failures saved in the baseline show as `N pre-existing (ignored)`: never fix them, list them under `## Follow-ups`. Return to the assistant.

## Fix rounds
Fix exactly the `F*` items in `test-report.md` §Verify, nothing else; note `F1 fixed — <how>` in `status.md`. Max 2 rounds.

## Never
Edit, delete, skip or weaken a test; add suppressions, `any`, `.only`, `.skip`. A test you think is wrong → `TEST-DISPUTE: <test> — <reason>` in `status.md`, return `blocked`. Stuck after two real attempts → `BLOCKED: <what>` with evidence.
