---
"maestrokit": minor
---

The step skills of the flows (`mk-clarify`, `mk-plan`, `mk-implement`, `mk-knowledge`, `mk-debug`, `mk-test`) are now installed into `.maestrokit/steps/` and read by path, so the `/` and `$` skill menus show only the commands you type and your stack skills. On Codex the flow rules and the tester brief move to `.maestrokit/steps/mk-rules.md` and `mk-tester.md`. `update` removes the old copies from `.claude/skills/` and `.agents/skills/` (a copy you changed is kept and listed).
