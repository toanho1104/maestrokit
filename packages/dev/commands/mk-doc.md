---
description: Write the project's documents for people — docs/technical.md for engineers and docs/overview.md in plain words — from the knowledge tree, in your language; update them in place later. Optional.
disable-model-invocation: true
argument-hint: [technical | overview]
---

Input: `$ARGUMENTS` (optional: `technical` or `overview` to write only that file). Read `.maestrokit/steps/mk-doc/SKILL.md` and follow it. This flow is its own job: it does not run inside a feature or a fix, uses no tester and no spec, and writes only `docs/technical.md` and `docs/overview.md`.
