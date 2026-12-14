# maestrokit

## 0.1.0-beta.8

### Patch Changes

- 79b4dbc: The library choices table of the `rn-core` and `flutter-core` stack skills now also says where the vibe edition uses it. No change to the flows of this package.

## 0.1.0-beta.7

### Patch Changes

- 5b44a6b: Clarify and debug now ask on until nothing blocks (no total cap on questions; a numbered list of open points and a count each round). The code map ignores `ios`, `android`, `dist` and `build` next to every package manifest, and folder map files can no longer share a name. `lookup` also searches the knowledge areas, and `stale` shows a file that a listed file imports and no note lists. Installs for Codex, Cursor and Antigravity add the tester text only to the flows that use a tester, drop a sentence about Claude Code rule loading, and hide stack skills from automatic use in Cursor. A non-interactive `init` names the suggested stack skills. Several wording fixes in the flow texts.

## 0.1.0-beta.6

### Patch Changes

- fa689d9: Fixes found in review. The stale check now reads a Sources row whose file name has no backticks, and lists as new only the source files the code map would index (no tests, READMEs, images or JSON). The close check reports a changed source file that no knowledge note lists (NO-NOTE); a "Knowledge: none" line in the part's status file turns that off. The vibe assistant's small-change path now ends on verify instead of the close check, makes an empty first commit in a repository with no commit yet, and its assistant rule says it is for the main conversation only. The Claude Code mk commands can no longer be started by the model, only by you.

## 0.1.0-beta.5

### Minor Changes

- 2c4858b: When your request is still unclear after the first questions, the assistant now asks another round about only what remains, and writes no spec or plan until it can say what done means. Questions stay few per round with options and a recommendation, and after the last round the recommended choice is taken and named in the summary.

## 0.1.0-beta.4

### Minor Changes

- 3ee7f57: New project documentation on request: two Markdown files written from what the tool already knows about your project, one for engineers and one in plain words for everyone else, in your language. Ask again later and only the parts that changed are rewritten. In maestrokit type the new document command; in maestrokit-vibe just ask for the project documentation.

## 0.1.0-beta.3

### Minor Changes

- eb38426: Rename `/mk-feat-notest` to `/mk-feat-fast` and `/mk-fix-notest` to `/mk-fix-fast` (the Codex, Antigravity and Cursor skills too). Behavior is unchanged: one agent, no new tests, typecheck, lint and existing tests still run. `maestrokit update` removes the old command files if you did not edit them, installs the new ones, and lists an edited old file as "no longer shipped".
- eb38426: `/mk-learn-shallow` and `/mk-learn-deep` now propose `design-system.md` (tokens, shared components, patterns) for a project that already has screens, built from the code map and the theme / token files; it is written after you approve it at the gate, an existing one is kept, and a project without screens gets none.
- eb38426: Next.js projects now get a core stack skill, `nextjs-core`. `maestrokit detect` and the learn step offer it when `package.json` depends on `next`, and `maestrokit skills add nextjs-core` installs it. It is short: it sends the agent to the Next.js docs that match the installed version first (the bundled docs on Next.js 16.2 and later), then holds a few rules for the server/client boundary, secrets, Server Actions, caching, errors and screen states.
- eb38426: `/mk-feat` now designs the UI in the plan when a feature has screens: per screen the layout, the components to reuse, the tokens, what each state shows (loading, empty, error, success), accessibility labels and dark mode. The design follows a project design system, `.maestrokit/knowledge/design-system.md`, proposed from your existing code on the first UI feature and approved with the plan. The tester writes a case per state and reports raw colour, size or spacing values in UI files as findings. No new command, role or approval step.

### Patch Changes

- eb38426: Build a design system in code: send images (a button, a card, a palette) or exact values (hex codes, fonts) and get tokens, base components and a gallery screen, add one component at a time, or tidy a messy app step by step with a mapping from old raw values to tokens. A new step skill, `mk-design-system`, covers it in both editions; the tester checks a test per component variant and state, and that the gallery renders. No new command, role or approval step.
- eb38426: The flows no longer ask for approval on the read-only commands they run themselves (`git hash-object`, `git rev-parse`, `tail`, `grep`): `init` and `update` add them to the allow rules.
- eb38426: Install and update with `npx maestrokit@beta init` / `npx maestrokit@beta update`; nothing is added to the project. `verify`, `stale`, `map`, `where` and `check-structure` print a one-line warning when another maestrokit version runs than the one the project was set up with (for example an old global copy).
- eb38426: `/mk-feat` and `/mk-fix` now start one `mk-tester` per flow and keep sending it the later steps instead of starting a fresh tester each time; if the tester cannot be reached or its context is too large, a fresh one reads `test-report.md` and takes over.
- eb38426: README: a "check first" table at the top of Quick start: what you need, which agents and stacks are supported, how other stacks work, and what is not supported yet (monorepo workspaces).
- eb38426: README: which flow to use, and how your own skills and other stacks work with the flows.
- eb38426: README: a short first part (why maestrokit, quick start in two commands, the flows, what it never does) and the details folded into a Reference part; every `init` / `update` example uses `npx maestrokit@beta`.
- eb38426: README: suggest a mid-tier model, with the results of a Sonnet vs Opus run on one feature.
- eb38426: README: Flutter users without Node.js get a pointer to install the LTS from nodejs.org; it is only needed to run the CLI.
- 1b53aa3: README: points to maestrokit-vibe, the edition for people who build an app by chatting with Claude Code.
- eb38426: `maestrokit detect`, `skills add --suggested` and the learn step of `init` now say in one line when a main language of the project has no shipped stack skill (`detect --json` gains an `uncovered` list). The flows still work; add your own `-core` / `-testing` skill.
- eb38426: When a main language of the project has no shipped stack skill, `maestrokit detect`, `skills add --suggested` and the learn step now offer three options: skip, have the agent write a small `<language>-core` and `<language>-testing` skill from the official docs and your code (the recommended default), or add an outside skill. The written skills are marked project-made and `update` never overwrites them.
- eb38426: `/mk-feat` designs the UI only when the request changes what the user sees or comes with a design (a screenshot, a design file, a link). Logic-only work in an app with screens no longer gets a `## UI` section or a UI design step. The approval gate after the plan now names the design system.
- eb38426: `update --agent <agents>` changes the installed agents and keeps `.maestrokit/` (knowledge tree, specs, settings); before, switching agents meant `uninstall` and `init`, which deleted them.
- eb38426: `maestrokit update` now stops when the project was set up with a newer version than the one running (for example an old global copy), and tells you how to run the right version; `--force` goes back on purpose. A file you edited to exactly the new content is no longer listed as kept.
- eb38426: `update` no longer lists a file you changed, or suggests `--force`, when this version ships nothing new for it (for example the tester's `model:` you set on Antigravity or Cursor).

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
