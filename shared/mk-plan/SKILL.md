---
name: mk-plan
description: Step 2 of /mk-feat — design and tasks in one short plan.md (decisions, files by the placement map, interfaces as signatures, dependencies, tasks with AC map), plus the one-time structure item and the test-setup check.
kind: role
tier: 1
version: 1.5.0
---

# mk-plan

## Read (R2)
`requirements.md`, `.maestrokit/knowledge/structure.md`, the module notes and only the entry files the change touches. Library APIs: RN — the installed `.d.ts`; Flutter — the package's source in the pub cache or its docs for the version in `pubspec.lock`.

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
From `.maestrokit/stack.yaml`: the variant's `commands.install` first, else the profile's `install` (`install_dev` for dev tools). A lockfile map → the entry for the lockfile the project has; no lockfile → ask which package manager (R1). Run only after gate ② approves the dependency.

## Library choices
For every task that touches a common problem (forms + validation, API calls, global state, storage, secrets, navigation) — also when the request says "simple":
1. `structure.md` `Libraries:` already answers it → use that answer; no question.
2. A library for it in the manifest → reuse it (R3); no question. RN: `package.json` `dependencies` / `devDependencies`; Flutter: `pubspec.yaml` `dependencies` / `dev_dependencies`.
3. Otherwise read the stack skill's `references/common-choices.md` and add to gate ②: `Library choice — <problem>: (a) <library> (recommended: <why>) (b) no dependency (<when it is enough>)`; default (a).
4. The answer goes to `structure.md` `Libraries:` (`<problem>: <library>` or `<problem>: none (declined)`), so it is not asked again. An approved library is a plan dependency, installed only after gate ② with the install command from `.maestrokit/stack.yaml`.

## Structure item (first flow only)
`.maestrokit/knowledge/structure.md` missing → read `references/structure-first.md` and propose the placement map it describes; the developer approves it at gate ②, `mk-knowledge` writes `structure.md`.

## Test setup
No test runner — none of `.maestrokit/stack.yaml` `test_detect` matches (e.g. no `jest` config; no `flutter_test` in `dev_dependencies` for a Flutter app or plugin, no `test` for a Dart package) → say so at gate ②: add one as a task (dependency needs approval) or run this flow without new tests. Declined → continue like `/mk-feat-notest` and note `Test setup: declined` in `structure.md`, so it is not asked again.

Gate ②: show decisions, tasks with the AC map, new dependencies, the library choice items, the structure item, the test-setup answer, risks with the users of changed exports.
