# Structure item (first flow only)
Read by `mk-plan` when `.maestrokit/knowledge/structure.md` does not exist.

1. Count where files are now: `git ls-files src app | sed 's#/[^/]*$##' | sort | uniq -c` (Flutter: `git ls-files lib test | …`; no git → `find src app -type f` / `find lib test -type f`).
2. Compare with the template for the stack in `.maestrokit/stack.yaml`: `references/structure-expo.md`, `references/structure-rn-bare.md` or `references/structure-flutter.md` (Flutter apps only — plugins and Dart packages: see the package-layout line below).
3. Propose: one layout used by ~70–80 % of files → keep it · mixed → the template for **new** code only, old code is not moved · two folders for one kind of file → ask which one · empty project → the template.
   Flutter plugin or pure Dart package (`.maestrokit/stack.yaml` id `dart`, or variant `plugin`): no template — keep the package layout (`lib/`, `lib/src/`, `test/`, `example/`); new code goes under `lib/src/`, the public API is exported from `lib/<package>.dart`.
4. The developer approves it at gate ②; `mk-knowledge` writes `structure.md`.
