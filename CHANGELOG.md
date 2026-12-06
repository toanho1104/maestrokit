# maestrokit

## 0.1.0-beta.2

### Minor Changes

- 0a9f1da: `init --agent antigravity` installs maestrokit for Google Antigravity (experimental): the flows as `/mk-*` skills in `.agents/skills/`, the tester as the subagent `.agents/agents/mk-tester.md`, the flow rules as a step file and the always-on rule as a block in `AGENTS.md`; `update` and `uninstall` handle them. `--agent` now takes a comma-separated list (`claude,antigravity`; `both` still means `claude,codex`), and the terminal prompt lets you pick several agents. Codex and Antigravity cannot be installed together yet.
- 0a9f1da: `maestrokit map` now also writes a readable code map, `.maestrokit/knowledge/code-map/<folder>.md`: per file, each export with its signature and the files that use it (JavaScript / TypeScript and Dart). Only the md files whose content changed are rewritten, and `stale` and `where` keep them fresh. `/mk-learn` is split into `/mk-learn-shallow` (knowledge index, structure map and project commands, no notes) and `/mk-learn-deep` (the same plus a note per module you pick); `update` removes the old `/mk-learn`.
- 0a9f1da: `init --agent cursor` installs maestrokit for Cursor (experimental): the flows as `/mk-*` skills in `.cursor/skills/` that run only when typed, the tester as the subagent `.cursor/agents/mk-tester.md`, the flow rules as a step file and the always-on rule as a block in `AGENTS.md`; `update` and `uninstall` handle them. `init` prints the commands to allow; it never writes `.cursor/permissions.json`. Cursor can be installed with Claude Code but not yet with Codex or Antigravity.
- 0a9f1da: Add `maestrokit detect` (languages and manifests of the whole repo, suggested stack skills) and `maestrokit skills add <names…> | --suggested`. Stack skills now declare when they apply with `detect:` in their frontmatter.
- 0a9f1da: `init` now needs a git repository (it stops with "run `git init` first" and installs nothing) and no longer detects a stack: it installs only maestrokit's own files, in any folder. Right after the install it offers the learn step — Deep, Shallow or Skip (`--learn deep|shallow|skip`; scripts default to skip): Deep and Shallow build the code map, install the stack skills `detect` suggests (you pick them in a terminal) and print `/mk-learn-deep` or `/mk-learn-shallow` to type in the agent. `.maestrokit/stack.yaml` and the seeded `commands:` are gone; `update` keeps the stack skills of an older install and removes its `stack.yaml`. The README explains the approval prompts the flows trigger.
- 0a9f1da: Step 1 of `/mk-feat` and `/mk-fix` now checks that the request fits the command: a bug sent to `/mk-feat` (or new behavior sent to `/mk-fix`) is recommended to the other flow, and you choose to switch or keep going. A request with several features is split in dependency order into `.maestrokit/backlog.md` (approved at the first gate); each run builds one, and `/mk-feat` with no description starts the next open one. Clarifying questions come in rounds of at most 5 (at most 17 in total), each round only asking what the previous answers raised.
- 0a9f1da: Project commands now live in `.maestrokit/config.yml` `commands:` (`typecheck`, `lint`, `test`, `test_related`, `format`, `install`, `install_dev`; a value is a command or `{ skip: <reason> }`). `verify` runs them first, then the `package.json` scripts; a step with neither prints `no command — set commands.<step> in .maestrokit/config.yml`. An invalid `commands:` stops `verify` with exit 1. `init` fills `commands:` from the detected stack, `update` adds it once to older installs, and the allow rules for Claude Code and Codex come from these commands and the project's scripts. The flows ask once for a missing command, and the process skills no longer name a stack.
- 0a9f1da: The step skills of the flows (`mk-clarify`, `mk-plan`, `mk-implement`, `mk-knowledge`, `mk-debug`, `mk-test`) are now installed into `.maestrokit/steps/` and read by path, so the `/` and `$` skill menus show only the commands you type and your stack skills. On Codex the flow rules and the tester brief move to `.maestrokit/steps/mk-rules.md` and `mk-tester.md`. `update` removes the old copies from `.claude/skills/` and `.agents/skills/` (a copy you changed is kept and listed).

### Patch Changes

- 0a9f1da: Codex, Antigravity and Cursor flows now say to start a new chat where the flow suggests `/clear`; on Antigravity and Cursor they also say the tester's model is set in its subagent file (`testerModel` applies to Claude Code and Codex only, as the README now explains). In a terminal, `init` suggests Cursor for a project with a `.cursor/` folder, and no longer suggests Codex just because `AGENTS.md` exists.
- 0a9f1da: `init` names each learn command once when several agents type the same one (`claude,cursor` shows `/mk-learn-shallow` once). Installs without Codex no longer carry the Codex-only notes in the step files, and the implement step lists the skills folders without naming agents.
- 0a9f1da: `map --top` lists only app files: test files are neither listed nor counted as importers.
- 0a9f1da: README: the status line names Codex support as experimental.
- 0a9f1da: `verify`: a known error line that names a temp folder or a hex id (git sha, request id, `0x` address) is no longer reported as new on the next run.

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
