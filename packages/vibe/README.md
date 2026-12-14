# maestrokit-vibe

> Build an app by chatting with Claude Code. An independent tester writes the tests first, the work goes one small part at a time, and the AI keeps knowing your app as it grows.

**Status:** beta (`0.x`) — Claude Code, Codex experimental; commands and installed files can still change between releases.

## Why maestrokit-vibe
- **An independent tester.** A separate tester writes the tests before any code, and the developer cannot change them: a hook blocks the edit. The tester then checks the result.
- **One small part at a time, with a restore point.** Each part ends in one commit, so you can go back to any earlier state.
- **A knowledge tree.** Short notes and a code map keep the AI aware of the whole app as it grows, instead of drifting from what it built last week.
- **Asks in plain words, never guesses.** When something is unclear you get a short question with options and a recommendation.
- **You never need to read code.** The report says what changed, what was checked and how to try it.

## Who it is for
People who build an app by describing it to an AI, without wanting to follow every line of code. The problem it solves: as an app grows, the AI drifts, forgets earlier decisions and breaks what worked. maestrokit-vibe adds a tester, a memory and small steps so that does not happen.

## Quick start
Check first, so you do not lose time:

| | |
|---|---|
| **You need** | Node.js 22.12 or newer ([nodejs.org](https://nodejs.org)), Git, and Claude Code or Codex (experimental) |
| **Agent** | Claude Code · Codex (experimental) |
| **Stacks with built-in skills** | React Native / Expo · Flutter · Next.js (core skill) |
| **Not yet** | Other agents (Cursor, Antigravity) · monorepo workspaces |

1. In an empty folder, or in an existing app, run:
   ```
   npx maestrokit-vibe@beta init
   ```
2. Open Claude Code in that folder and say what you want to build. In an empty folder the first part creates the app: a web app (Next.js) for a website, or a phone app (Expo or Flutter), with options and a recommendation for each costly choice.
3. Read the short plan, then type the go phrase it ends with.

To try a mobile app, install Expo Go on your phone.

To get documents about your app for other people, say "write the project documentation": you get a technical file and an overview in plain words in `docs/`.

### Codex (experimental)
Codex support is not confirmed yet. The installed files are tested, but a full run inside Codex (the developer and tester agents, the guard hooks) has not been checked end to end, and the Codex IDE extension has not been checked at all. Expect rough edges; Claude Code is the supported agent.

1. Run `npx maestrokit-vibe@beta init --agent codex`.
2. Open Codex in that folder, open `/hooks` once and trust the two maestrokit hooks. Without that step the guard does not run.
3. Say what you want to build, as with Claude Code. There is no command to type: `$mk…` shows nothing, because this edition installs no skills for Codex. Just chat.

What differs: the assistant rule is in `AGENTS.md`, the developer and tester are custom agents in `.codex/agents/`, and there is no edit guard, so the roles rest on the rules alone.

## Talk first, then plan
Talking is the default: ask a question or share an idea and the assistant answers like a plain conversation, with several directions, what each gives and costs, and what you may have missed. It makes a plan only when you ask, and says so in one line first.
For a new app, the plan is: create the app, then a foundation (structure, navigation, data, design, test setup, designed from the whole feature list), then the features. Any stack is allowed; Next.js, Expo and Flutter come with ready skills.

## What happens in a part
1. You describe the change; the assistant writes a short spec with checkable acceptance criteria.
2. The tester writes failing tests from the spec.
3. The developer writes the code until the tests pass; the tester checks the result.
4. The assistant updates the knowledge tree and notes, then reports in plain words and makes one commit.

You can pick a fast run without the tester: the spec is still written and the existing tests still run, but no new tests are added. For the first app, payments or money, login or accounts, stored user data and bug fixes the assistant recommends the tester, with a reason; it is never forced.

Talk through several parts first, then run them all in one go.
The progress is kept in `.maestrokit/run.md`, so you can resume after a break: say "continue".
A part that keeps failing is put back, its error goes in the final report, and the other parts go on.

## Quick fixes
A small tweak to a wording, colour, spacing or layout skips the spec and the tester: one quick fix, the existing tests still run, and the report says so.

## Go back
Say "go back" (or undo, revert) in any wording. You pick one of the last parts and get a new commit that undoes it; history is kept.

## Where things live
`.maestrokit/` holds the knowledge tree, notes, plan, the step files and the hook script (`.maestrokit/hooks/`); your code stays where it was. `.claude/` holds the agents, the rules and the settings entry that runs the hook.

With Codex, `AGENTS.md` and `.codex/agents/` hold the rules and agents, and `.codex/hooks.json` runs the guard.

## Requirements
Node.js 22.12 or newer, Git, Claude Code or Codex. Expo Go to try a mobile app on your phone.

## Built with maestrokit
maestrokit-vibe shares its engine with [maestrokit](https://github.com/toanho1104/maestrokit), the edition with requirement and plan gates for developers who read the code.

## Feedback
Bugs and ideas: [GitHub issues](https://github.com/toanho1104/maestrokit/issues).

## License
MIT. Third-party sources: [THIRD_PARTY.md](THIRD_PARTY.md).
