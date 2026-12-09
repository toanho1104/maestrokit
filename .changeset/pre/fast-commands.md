---
"maestrokit": minor
---

Rename `/mk-feat-notest` to `/mk-feat-fast` and `/mk-fix-notest` to `/mk-fix-fast` (the Codex, Antigravity and Cursor skills too). Behavior is unchanged: one agent, no new tests, typecheck, lint and existing tests still run. `maestrokit update` removes the old command files if you did not edit them, installs the new ones, and lists an edited old file as "no longer shipped".
