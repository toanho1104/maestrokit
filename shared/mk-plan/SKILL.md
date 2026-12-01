---
name: mk-plan
description: Step 2 of /mk-feat — design and tasks in one short plan.md (decisions, files by the placement map, interfaces as signatures, dependencies, tasks with AC map), plus the one-time structure item and the test-setup check.
kind: role
tier: 1
version: 1.4.0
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
none | <pkg> — why (installed only after gate ②; Expo: `npx expo install <pkg>`; Flutter: `flutter pub add <pkg>`, dev: `flutter pub add --dev <pkg>`; Dart package: `dart pub add <pkg>`, dev: `dart pub add --dev <pkg>`)
## Tasks
- T1 <goal> · files · covers AC1, AC2
## Risks
```
- Every AC is covered by a task; tasks are ordered, each one a complete, checkable change.
- Name the existing component, hook or helper you will reuse (R3) — find it with `npx maestrokit where <name>`.
- Interfaces must be exact: the tester writes tests against them before any code exists.

## Library choices
For every task that touches a common problem (forms + validation, API calls, global state, storage, secrets, navigation) — also when the request says "simple":
1. `structure.md` `Libraries:` already answers it → use that answer; no question.
2. A library for it in the manifest → reuse it (R3); no question. RN: `package.json` `dependencies` / `devDependencies`; Flutter: `pubspec.yaml` `dependencies` / `dev_dependencies`.
3. Otherwise read the stack skill's `## Common choices` and add to gate ②: `Library choice — <problem>: (a) <library> (recommended: <why>) (b) no dependency (<when it is enough>)`; default (a).
4. The answer goes to `structure.md` `Libraries:` (`<problem>: <library>` or `<problem>: none (declined)`), so it is not asked again. An approved library is a plan dependency, installed only after gate ② (Expo: `npx expo install <pkg>`; Flutter: `flutter pub add <pkg>`).

## Structure item (first flow only, D231)
If `.maestrokit/knowledge/structure.md` does not exist:
1. Count where files are now: `git ls-files src app | sed 's#/[^/]*$##' | sort | uniq -c` (Flutter: `git ls-files lib test | …`; no git → `find src app -type f` / `find lib test -type f`).
2. Compare with the template for the stack in `.maestrokit/stack.yaml`: `references/structure-expo.md`, `references/structure-rn-bare.md` or `references/structure-flutter.md` (Flutter apps only — plugins and Dart packages: see the package-layout line below).
3. Propose: one layout used by ~70–80 % of files → keep it · mixed → the template for **new** code only, old code is not moved · two folders for one kind of file → ask which one · empty project → the template.
   Flutter plugin or pure Dart package (`.maestrokit/stack.yaml` id `dart`, or variant `plugin`): no template — keep the package layout (`lib/`, `lib/src/`, `test/`, `example/`); new code goes under `lib/src/`, the public API is exported from `lib/<package>.dart`.
4. The developer approves it at gate ②; `mk-knowledge` writes `structure.md`.

## Test setup (D224)
No test runner (RN: no `test` script, no `jest` config; Flutter app or plugin: no `flutter_test` in `pubspec.yaml` `dev_dependencies`; Dart package: no `test` there) → say so at gate ②: add one as a task (dependency needs approval) or run this flow without new tests. Declined → continue like `/mk-feat-notest` and note `Test setup: declined` in `structure.md`, so it is not asked again.

Gate ②: show decisions, tasks with the AC map, new dependencies, the library choice items, the structure item, the test-setup answer, risks.
