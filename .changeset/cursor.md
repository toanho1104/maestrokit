---
"maestrokit": minor
---

`init --agent cursor` installs maestrokit for Cursor (experimental): the flows as `/mk-*` skills in `.cursor/skills/` that run only when typed, the tester as the subagent `.cursor/agents/mk-tester.md`, the flow rules as a step file and the always-on rule as a block in `AGENTS.md`; `update` and `uninstall` handle them. `init` prints the commands to allow; it never writes `.cursor/permissions.json`. Cursor can be installed with Claude Code but not yet with Codex or Antigravity.
