---
"maestrokit-vibe": minor
---

Two new commands, `npx maestrokit-vibe log` and `npx maestrokit-vibe minutes`, keep the time of a run honest: the log lines and the resume after a break get their time from the clock, and the report's minutes leave the break out and say how often the run was interrupted. The assistant's main skill is now much smaller: the run, the spec template, the quick-fix path and going back are read from their own files only when needed, which saves tokens in every turn that only plans or asks.
