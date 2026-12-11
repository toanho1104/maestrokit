---
description: Build one feature with the maestrokit flow using one agent and no new tests — cheaper and faster than /mk-feat, but nothing checks the work independently. Typecheck, lint and the existing tests still run.
disable-model-invocation: true
argument-hint: <feature description>
---

Input: `$ARGUMENTS`. Run `.claude/commands/mk-feat.md` exactly, with these changes:

- **One agent:** `main · Analyst`, `Architect`, `Developer`, `Knowledge keeper`, `Lead` as in `mk-feat.md`.
- **No mk-tester.** Steps 3 and 5 are `skipped` in `status.md`; nothing replaces them.
- **No tests at all.** Never write, suggest or propose tests; do not load `mk-test` or the project's testing skill (`*-testing`). List no manual check steps — not in `status.md`, not in the report. The developer chose this flow to skip them.
- **`Next:` line and `## Knowledge notes`** in `status.md` work as in `mk-feat.md`.
- **Step 0** still records the baseline (`npx maestrokit verify --save-baseline`); a step it reports `no command` → ask once for it, write `.maestrokit/config.yml` `commands:` and record the baseline again (as in `/mk-feat`).
- **Step 4** ends with the full verify (`npx maestrokit verify`); only failures that are not in the baseline count. A new failure → fix the code; an existing test that now looks wrong → stop and ask (never edit, skip or weaken it).

## Report
Replaces the report of `mk-feat.md`, in this order:
1. `⚠ NO NEW TESTS (/mk-feat-fast)`
2. Result: what was built, ≤ 3 lines.
3. One line per AC: `AC<n> → <files>`.
4. The verify lines as printed (one per step).
5. Follow-ups: pre-existing failures once (counts per step), ideas outside the scope.
6. Suggested commit: `<type>(<scope>): …` for the developer to run. `.maestrokit/` is never part of it.

`⚠ NOT VERIFIED: <what>` goes right after line 1, only when verify could not run or a step still has new failures.
Then clean up `<spec>` as `mk-feat.md` says.
