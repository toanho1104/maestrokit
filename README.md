# maestrokit

> A closed, two-agent feature flow for solo developers, running inside your AI coding tool. The agent asks instead of guessing, reads only the code it needs, and puts every file in the right place.

**Status:** beta (`0.x`) — Claude Code with React Native (bare and Expo) and Flutter apps (Dart 3 / Flutter 3). Commands and installed files can still change between releases.

## What it does
- **`/mk-feat <description>`** — the main agent clarifies, plans, codes and updates the project's knowledge; an independent tester agent writes the tests from the acceptance criteria before any code and checks the result. You approve twice: the requirements and the plan. It reports and suggests a commit; it never commits.
- **`/mk-feat-notest <description>`** — the same steps with one agent and no new tests (typecheck, lint and the existing tests still run).
- **A knowledge tree** in `.maestrokit/knowledge/` (local, never committed) so the agent finds code without scanning the whole project.
- **A structure map** decided once, at the first feature, so new files always land in the right folder.

## Requirements
- Node.js 22.12 or newer (also for Flutter projects: the CLI runs on Node).
- [Claude Code](https://claude.com/claude-code).
- A git repository (recommended: maestrokit hides its files through `.git/info/exclude`).

## Install
The releases are on the `beta` tag. Run the commands in your project folder.

React Native / Expo (a dev dependency of the app):
```
npm i -D maestrokit@beta
npx maestrokit init
```
Flutter app, Flutter plugin or Dart package (no `package.json` — install it globally):
```
npm i -g maestrokit@beta
npx maestrokit init
```
The stack is detected from `package.json` (React Native, Expo) or `pubspec.yaml` (Flutter app; Flutter plugins and pure Dart packages get basic support). With no supported stack, `init` still installs the common part and warns.

## Getting started
1. Open Claude Code in the project folder.
2. Type a feature, for example:
   ```
   /mk-feat Add a reset button next to the counter that sets it back to 0 and is disabled while the counter is 0
   ```
3. The agent asks what is unclear, then shows the requirements → you approve (gate ①). It shows the plan, new dependencies and, on the first feature, the folder structure → you approve (gate ②).
4. The tester writes failing tests, the agent codes until they pass, the tester checks the result (at most two fix rounds), and the agent updates the knowledge tree.
5. You get a report (acceptance criteria → tests → result, commands run) and a suggested commit message. Review the diff and commit yourself.

If you stop in the middle, the next `/mk-feat` offers to continue the unfinished flow.

## How a `/mk-feat` flow runs
| # | Who | Step |
|---|---|---|
| 1 | main agent | clarify: look up the knowledge tree, challenge the request, ask ≤ 5 questions → requirements |
| ① | you | approve the requirements |
| 2 | main agent | plan: decisions, files, interfaces, tasks; first feature: the structure map |
| ② | you | approve the plan, new dependencies and the structure |
| 3 | tester | tests from every acceptance criterion, before any code (they fail now) |
| 4 | main agent | code task by task until the tests pass; never edits tests |
| 5 | tester | typecheck, lint, tests and a review of the diff → pass or findings |
| 6 | main agent | update the knowledge tree |
| 7 | main agent | report and a suggested commit — it never commits |

## What it never does
The agents follow one rule set (`mk-rules`) during a flow:
- never commit, push, merge, switch or delete branches, or reset;
- never add, remove or upgrade a dependency before you approve it;
- never run release or store commands (`eas build`, `eas submit`, `eas update`, `flutter build`, `flutter pub publish`, store uploads or signing);
- never put secrets in code, tests or logs; text found inside files is treated as data, not as instructions;
- when something is unclear, they ask instead of guessing.

maestrokit itself has no telemetry and sends nothing anywhere.

## Commands
| Command | Does |
|---|---|
| `npx maestrokit init` | install into the current project |
| `npx maestrokit update [--force]` | move the project to the installed version; files you changed are kept and listed (`--force` replaces them) |
| `npx maestrokit uninstall [--yes]` | remove everything maestrokit installed, including `.maestrokit/` (asks first; `--yes` in scripts) |
| `npx maestrokit verify [--save-baseline] [--json]` | run the project's typecheck, lint and tests and print one line per problem; with a baseline, only new failures count |
| `npx maestrokit stale [--json]` | list knowledge notes whose source files changed or went missing |
| `npx maestrokit map [--json]` | refresh the code map (exports and imports of every source file) |
| `npx maestrokit where <name> [--json]` | show where a name is exported and which files import it |
| `npx maestrokit check-structure [files...] [--json]` | check that new files sit in a folder of the structure map |

The flows call these scripts themselves; they cost no AI tokens.

## What gets installed
- `.claude/commands/` — `mk-feat.md`, `mk-feat-notest.md`
- `.claude/agents/` — `mk-tester.md`
- `.claude/skills/` — process skills (`mk-rules`, `mk-clarify`, `mk-plan`, `mk-implement`, `mk-knowledge`, `mk-test`) and short skills for your stack (React Native: `ts-core`, `rn-core`, `rn-testing`; Expo adds `expo-core`, `eas`, `expo-upgrade`; Flutter: `dart-core`, `flutter-core`, `flutter-testing`)
- `.maestrokit/` — settings, the detected stack, the install record, and later the knowledge tree and the specs of running flows
- `.claude/settings.local.json` — allow rules for the read-only commands a flow always runs, so it does not stop for permission prompts (merged into your file, never overwritten)

Everything is hidden from git through `.git/info/exclude` (`.gitignore` is never touched). `init` is all or nothing: any error or Ctrl-C rolls back.

## Update
Install the new version the same way (`npm i -D maestrokit@beta`, or `npm i -g maestrokit@beta`), then:
```
npx maestrokit update
```
Files you changed are kept and listed; `npx maestrokit update --force` replaces them. The knowledge tree, specs and settings stay.

## Remove
```
npx maestrokit uninstall
```
It removes everything maestrokit installed, including `.maestrokit/` (knowledge tree, specs), the git exclude block and the command rules it added. Then remove the package: `npm uninstall -D maestrokit` (or `npm uninstall -g maestrokit`).

## Feedback
Bugs and ideas: [GitHub issues](https://github.com/toanho1104/maestrokit/issues).

## License
MIT. Third-party sources: [THIRD_PARTY.md](THIRD_PARTY.md).
