---
"maestrokit": patch
---

When a main language of the project has no shipped stack skill, `maestrokit detect`, `skills add --suggested` and the learn step now offer three options: skip, have the agent write a small `<language>-core` and `<language>-testing` skill from the official docs and your code (the recommended default), or add an outside skill. The written skills are marked project-made and `update` never overwrites them.
