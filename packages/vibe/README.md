# maestrokit-vibe

> Build an app by chatting with Claude Code. An independent tester writes the tests first, the work goes one small part at a time, and the AI keeps knowing your app as it grows.

**Status:** beta (`0.x`) — Claude Code only; commands and installed files can still change between releases.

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
| **You need** | Node.js 22.12 or newer ([nodejs.org](https://nodejs.org)), Git, and Claude Code |
| **Agent** | Claude Code only |
| **Stacks with built-in skills** | React Native / Expo · Flutter · Next.js (core skill) |
| **Not yet** | Other agents · monorepo workspaces |

1. In an empty folder, or in an existing app, run:
   ```
   npx maestrokit-vibe@beta init
   ```
2. Open Claude Code in that folder and say what you want to build.
3. Read the short plan, then type the go phrase it ends with.

To try a mobile app, install Expo Go on your phone.

## What happens in a part
1. You describe the change; the assistant writes a short spec with checkable acceptance criteria.
2. The tester writes failing tests from the spec.
3. The developer writes the code until the tests pass; the tester checks the result.
4. The assistant updates the knowledge tree and notes, then reports in plain words and makes one commit.

## Quick fixes
A small tweak to a wording, colour, spacing or layout skips the spec and the tester: one quick fix, the existing tests still run, and the report says so.

## Go back
Say "go back" (or undo, revert) in any wording. You pick one of the last parts and get a new commit that undoes it; history is kept.

## Where things live
`.maestrokit/` holds the knowledge tree, notes, plan, the step files and the hook script (`.maestrokit/hooks/`); your code stays where it was. `.claude/` holds the agents, the rules and the settings entry that runs the hook.

## Requirements
Node.js 22.12 or newer, Git, Claude Code. Expo Go to try a mobile app on your phone.

## Built with maestrokit
maestrokit-vibe shares its engine with [maestrokit](https://github.com/toanho1104/maestrokit), the edition with requirement and plan gates for developers who read the code.

## Feedback
Bugs and ideas: [GitHub issues](https://github.com/toanho1104/maestrokit/issues).

## License
MIT. Third-party sources: [THIRD_PARTY.md](THIRD_PARTY.md).
