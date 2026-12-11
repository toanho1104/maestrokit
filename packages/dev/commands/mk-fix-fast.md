---
description: Fix one bug with the maestrokit flow using one agent and no new tests — cheaper and faster than /mk-fix, but nothing reproduces or checks the fix independently. The approval gate, typecheck, lint and the existing tests still run.
disable-model-invocation: true
argument-hint: <bug description>
---

Input: `$ARGUMENTS`. Run `.claude/commands/mk-fix.md` exactly, with these changes:

- **One agent:** `main · Lead`, `Analyst`, `Debugger`, `Developer`, `Knowledge keeper` as in `mk-fix.md`.
- **No mk-tester.** Steps 2 and 5 are `skipped` in `status.md`; nothing replaces them.
- **No new tests.** Never write, suggest or propose tests; do not load `mk-test` or the project's testing skill (`*-testing`).
- **The gate stays:** the developer still approves the cause and the fix.
- **Manual check steps:** the Analyst writes them in `bug.md` for every AC; the gate shows them.
- **Step 0** still records the baseline (`npx maestrokit verify --save-baseline`); a step it reports `no command` → ask once for it, write `.maestrokit/config.yml` `commands:` and record the baseline again (as in `/mk-feat`).
- **Step 4** ends with the full `npx maestrokit verify`; only failures that are not in the baseline count. A new failure → fix the code; an existing test that now looks wrong → stop and ask (never edit, skip or weaken it).

## Report
Replaces the report of `mk-fix.md`, in this order:
1. `⚠ NO NEW TESTS (/mk-fix-fast)`
2. Cause and fix, ≤ 3 lines.
3. One line per AC: `AC<n> → <files>`.
4. The verify lines as printed (one per step).
5. Manual check steps from `bug.md`, for the developer to run in the real environment.
6. Follow-ups: pre-existing failures once (counts per step), ideas outside the scope.
7. Suggested commit: `fix(<scope>): …` for the developer to run. `.maestrokit/` is never part of it.

`⚠ NOT VERIFIED: <what>` goes right after line 1, only when verify could not run or a step still has new failures.
Then clean up `<spec>` as `mk-fix.md` says.
