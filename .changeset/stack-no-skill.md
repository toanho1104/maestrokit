---
"maestrokit": patch
---

`maestrokit detect`, `skills add --suggested` and the learn step of `init` now say in one line when a main language of the project has no shipped stack skill (`detect --json` gains an `uncovered` list). The flows still work; add your own `-core` / `-testing` skill.
