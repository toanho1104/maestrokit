# maestrokit-vibe

## 0.1.0-beta.8

### Minor Changes

- 175a284: Two new commands, `npx maestrokit-vibe log` and `npx maestrokit-vibe minutes`, keep the time of a run honest: the log lines and the resume after a break get their time from the clock, and the report's minutes leave the break out and say how often the run was interrupted. The assistant's main skill is now much smaller: the run, the spec template, the quick-fix path and going back are read from their own files only when needed, which saves tokens in every turn that only plans or asks.
- 79b4dbc: The assistant now discusses ideas like a plain conversation: it gives several directions with what each gives and costs, pushes back, and moves to a plan only when you ask, announcing it in one line. A new app gets a foundation part (structure, navigation, data, design, test setup) designed from the whole feature list before the features, and costly choices such as web or phone, framework, data and sign-in come with 2–3 options and a recommendation. Any stack is allowed. Fixed answer layouts are looser: only the plan table, the spec summary and the report stay fixed.

### Patch Changes

- b99b8d9: A discussion now stays a discussion: the assistant no longer offers to start building, answers a wish like "it would be nice to also…" with one short question (keep discussing or make a plan), and gives 2–3 options with costs and a recommendation for hard-to-undo choices without dismissing an option you named. The first line when it moves to a plan is a plain notice. Time in a run comes from the clock, an interrupted run records `Resumed:` and its report leaves the break out, and a run keeps one "Knowledge notes" heading.
- 63602d2: README: say plainly that Codex support is not confirmed yet, and that there is no command to type on Codex.

## 0.1.0-beta.7

### Minor Changes

- ff26526: Talk through several parts first, then run them all in one go. The assistant now asks only what is costly to undo and picks names, wording and colours itself, tells you what it chose, and uses fixed layouts for questions, plans, summaries and reports. Nothing is installed or created in your app until you say go. The tester is recommended for risky parts but never forced. A run of several parts is kept in a file, so you can resume after a break; a part that keeps failing is put back and the others go on, with its error in the final report.

### Patch Changes

- 5b44a6b: Clarify and debug now ask on until nothing blocks (no total cap on questions; a numbered list of open points and a count each round). The code map ignores `ios`, `android`, `dist` and `build` next to every package manifest, and folder map files can no longer share a name. `lookup` also searches the knowledge areas, and `stale` shows a file that a listed file imports and no note lists. Installs for Codex, Cursor and Antigravity add the tester text only to the flows that use a tester, drop a sentence about Claude Code rule loading, and hide stack skills from automatic use in Cursor. A non-interactive `init` names the suggested stack skills. Several wording fixes in the flow texts.

## 0.1.0-beta.6

### Patch Changes

- e5b8b91: The assistant now asks up to 5 questions per round (3 rounds is the normal size) and keeps asking until the request is clear, instead of guessing after a few questions. It lists every unclear point first, asks about each part of a plan before that part starts, and only guesses technical details you never see.

## 0.1.0-beta.5

### Patch Changes

- fa689d9: Fixes found in review. The stale check now reads a Sources row whose file name has no backticks, and lists as new only the source files the code map would index (no tests, READMEs, images or JSON). The close check reports a changed source file that no knowledge note lists (NO-NOTE); a "Knowledge: none" line in the part's status file turns that off. The vibe assistant's small-change path now ends on verify instead of the close check, makes an empty first commit in a repository with no commit yet, and its assistant rule says it is for the main conversation only. The Claude Code mk commands can no longer be started by the model, only by you.

## 0.1.0-beta.4

### Minor Changes

- 2c4858b: When your request is still unclear after the first questions, the assistant now asks another round about only what remains, and writes no spec or plan until it can say what done means. Questions stay few per round with options and a recommendation, and after the last round the recommended choice is taken and named in the summary.

## 0.1.0-beta.3

### Minor Changes

- 3ee7f57: New project documentation on request: two Markdown files written from what the tool already knows about your project, one for engineers and one in plain words for everyone else, in your language. Ask again later and only the parts that changed are rewritten. In maestrokit type the new document command; in maestrokit-vibe just ask for the project documentation.
- 99dbd9b: In an empty folder, the first part can now create a web app (Next.js) as well as a phone app, and asks one plain question, web or phone, when your idea does not say. Every finished part also reports how many minutes it took and whether it was a full or a fast run.

## 0.1.0-beta.2

### Patch Changes

- Show the progress list in the agent's own live task list again, instead of printing it as plain text in the chat.

## 0.1.0-beta.1

### Minor Changes

- 3c13d66: Install for Codex as an experimental option: npx maestrokit-vibe init --agent codex writes the assistant rule into AGENTS.md, the developer and tester as Codex agents and the flow guard hooks. Open /hooks in Codex once to trust them. Codex has no edit guard, so the roles rest on the rules.
- 5661db8: Pick a fast run without the tester when you give the go, and follow a steady progress list that names who is working. Parts that touch the first app, payments, login, stored data or bug fixes always get the full run with tests.

## 0.1.0-beta.0

### Minor Changes

- 481eb20: First beta of maestrokit-vibe, maestrokit for people who build an app by chatting with Claude Code. An independent tester writes the tests first and the developer cannot change them, the work goes one small part at a time with a restore point after each, and a knowledge tree keeps the AI aware of the app as it grows. Stacks with built-in skills: React Native and Expo, Flutter, and Next.js (core skill).
