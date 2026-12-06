---
"maestrokit": minor
---

Project commands now live in `.maestrokit/config.yml` `commands:` (`typecheck`, `lint`, `test`, `test_related`, `format`, `install`, `install_dev`; a value is a command or `{ skip: <reason> }`). `verify` runs them first, then the `package.json` scripts; a step with neither prints `no command — set commands.<step> in .maestrokit/config.yml`. An invalid `commands:` stops `verify` with exit 1. `init` fills `commands:` from the detected stack, `update` adds it once to older installs, and the allow rules for Claude Code and Codex come from these commands and the project's scripts. The flows ask once for a missing command, and the process skills no longer name a stack.
