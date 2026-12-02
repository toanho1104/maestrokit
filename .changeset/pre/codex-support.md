---
'maestrokit': minor
---

Experimental Codex support: `init` asks which coding agent to install for (or takes `--agent claude|codex|both`). For Codex the flows install as `$mk-feat`, `$mk-feat-notest`, `$mk-fix`, `$mk-fix-notest` and `$mk-learn` skills in `.agents/skills/`, the always-on rule as a marked block in `AGENTS.md`, and allow rules in `.codex/rules/maestrokit.rules`; `update` and `uninstall` handle these files.
