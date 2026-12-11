# maestrokit-vibe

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
