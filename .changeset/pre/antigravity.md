---
"maestrokit": minor
---

`init --agent antigravity` installs maestrokit for Google Antigravity (experimental): the flows as `/mk-*` skills in `.agents/skills/`, the tester as the subagent `.agents/agents/mk-tester.md`, the flow rules as a step file and the always-on rule as a block in `AGENTS.md`; `update` and `uninstall` handle them. `--agent` now takes a comma-separated list (`claude,antigravity`; `both` still means `claude,codex`), and the terminal prompt lets you pick several agents. Codex and Antigravity cannot be installed together yet.
