# Quick fix — read for a small UI / text change

## Fast path — small UI / text changes
A wording, colour, spacing or layout tweak that changes no logic: skip the spec and the tester; read and follow the run rules: `rules/mk-rules.md` under the `.claude` folder, or `.maestrokit/steps/mk-rules.md` when there is no such file. Call the developer only; it runs `verify` and the existing tests and returns 1–2 lines for `## Knowledge notes`; you write the tree from them. The report says "quick fix, no new tests". Anything with logic, data or a new screen → a normal run. It ends when `npx maestrokit-vibe verify` exits 0, then the part commit (see "End of every part" in `.maestrokit/steps/mk-assist/references/run.md`).
