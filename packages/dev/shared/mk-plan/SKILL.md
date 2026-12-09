---
name: mk-plan
description: Step 2 of /mk-feat — design and tasks in one short plan.md (decisions, files by the placement map, interfaces as signatures, dependencies, tasks with AC map, the UI design when the requirements have `## UI`), plus the one-time structure item and the test-setup check.
kind: role
tier: 1
version: 1.9.0
---

# mk-plan

## Read (R2)
`requirements.md`, `.maestrokit/knowledge/structure.md`, the module notes and only the entry files the change touches. Library APIs: the installed package's types or source for the locked version, or its docs.

## plan.md (≤ 80 lines)
```
# <feature> — plan
## Decisions
- P1 <choice> — rejected: <option> (<why, one line>)
## Files
new: … (per structure.md) · changed: … · tests: … (mk-tester writes them)
## Interfaces
component props, hook and function signatures, types — no bodies
## Errors and states
error → what the user sees
## UI
only when `requirements.md` has `## UI`
## Dependencies
none | <pkg> — why (installed only after gate ②, see Install command)
## Tasks
- T1 <goal> · files · covers AC1, AC2
## Risks
```
- Every AC is covered by a task; tasks are ordered, each one a complete, checkable change.
- Name the existing component, hook or helper you will reuse (R3) — find it with `npx maestrokit where <name>`.
- Interfaces must be exact: the tester writes tests against them before any code exists.
- Every changed export → `npx maestrokit where <name>` → list its users under Risks (the tester checks them too, and gate ② shows them).

## Install command
`.maestrokit/config.yml` `commands.install` (`install_dev` for dev tools); none → ask for the command once and write it there (R1). Run only after gate ② approves the dependency.

## Library choices
For every task that touches a common problem (forms + validation, API calls, global state, storage, secrets, navigation) — also when the request says "simple":
1. `structure.md` `Libraries:` already answers it → use that answer; no question.
2. A library for it in the project's manifest(s) (dependencies and dev dependencies) → reuse it (R3); no question.
3. Otherwise read the stack skill's `references/common-choices.md` and add to gate ②: `Library choice — <problem>: (a) <library> (recommended: <why>) (b) no dependency (<when it is enough>)`; default (a).
4. The answer goes to `structure.md` `Libraries:` (`<problem>: <library>` or `<problem>: none (declined)`), so it is not asked again. An approved library is a plan dependency, installed only after gate ② with `commands.install` from `.maestrokit/config.yml`.

## Structure item (first flow only)
`.maestrokit/knowledge/structure.md` missing → read `references/structure-first.md` and propose the placement map it describes; the developer approves it at gate ②, `mk-knowledge` writes `structure.md`.

## UI design
Read `references/ui-design.md` only when `requirements.md` has `## UI`: it gives the `## UI` section of `plan.md` and the design-system item (first UI feature).

## Test setup
No test runner — no `test` command in `.maestrokit/config.yml`, no test script and no test framework in the manifest's dev dependencies → say so at gate ②: add one as a task (dependency needs approval) or run this flow without new tests. Declined → continue like `/mk-feat-fast` and note `Test setup: declined` in `structure.md`, so it is not asked again.

Gate ②: show decisions, tasks with the AC map, new dependencies, the library choice items, the structure item, the UI section, the design-system item, the test-setup answer, risks with the users of changed exports.
