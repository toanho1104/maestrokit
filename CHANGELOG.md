# maestrokit

## 0.1.0-beta.1

### Minor Changes

- 244f53e: Experimental Codex support: `init` asks which coding agent to install for (or takes `--agent claude|codex|both`). For Codex the flows install as `$mk-feat`, `$mk-feat-notest`, `$mk-fix`, `$mk-fix-notest` and `$mk-learn` skills in `.agents/skills/`, the always-on rule as a marked block in `AGENTS.md`, and allow rules in `.codex/rules/maestrokit.rules`; `update` and `uninstall` handle these files.
- 244f53e: New `/mk-fix` and `/mk-fix-notest` commands: reproduce a bug with a failing test, find the root cause, approve the fix once, then check it. Flow steps now name the role the agent plays.
- 244f53e: New optional `/mk-learn` command builds the knowledge tree up front for a project that already has code; `init` suggests it when it finds code, and `maestrokit map --top <n>` lists the most-imported files.

### Patch Changes

- 244f53e: Bug fixes: `verify` no longer passes a step that has a new error it cannot read; `verify` no longer fails a step when fixing a known error changes a summary count line.
- 244f53e: Install the flow rules into `.claude/rules/` (loaded only while a flow works on its spec files) and hide installed skills outside the flow.
- 244f53e: Leaner flow skills: agents keep your uncommitted work, read only what each step needs, and a fresh tester runs each test step.
- 244f53e: README: the commands table lists only `init`, `update` and `uninstall`; the helper scripts the flows run are no longer listed.
- 244f53e: `maestrokit stale <modules...>` reports only the named notes; `verify --save-baseline` reuses the baseline on an unchanged commit; `verify` fails a step on a new error line it cannot read.
- 244f53e: `mk-tester` writes at most seven test cases per acceptance criterion.
- 244f53e: Choose the model of `mk-tester` with `testerModel` in `.maestrokit/config.yml` (default `inherit`).

## 0.1.0-beta.0

### Minor Changes

- First beta: `npx maestrokit init` for React Native (bare and Expo) and Flutter apps, the `/mk-feat` and `/mk-feat-notest` flows, the knowledge tree, and the `verify`, `stale`, `map`, `where`, `check-structure`, `update` and `uninstall` commands.
