# maestrokit-vibe

## 0.1.0-beta.1

### Minor Changes

- 3c13d66: Install for Codex as an experimental option: npx maestrokit-vibe init --agent codex writes the assistant rule into AGENTS.md, the developer and tester as Codex agents and the flow guard hooks. Open /hooks in Codex once to trust them. Codex has no edit guard, so the roles rest on the rules.
- 5661db8: Pick a fast run without the tester when you give the go, and follow a steady progress list that names who is working. Parts that touch the first app, payments, login, stored data or bug fixes always get the full run with tests.

## 0.1.0-beta.0

### Minor Changes

- 481eb20: First beta of maestrokit-vibe, maestrokit for people who build an app by chatting with Claude Code. An independent tester writes the tests first and the developer cannot change them, the work goes one small part at a time with a restore point after each, and a knowledge tree keeps the AI aware of the app as it grows. Stacks with built-in skills: React Native and Expo, Flutter, and Next.js (core skill).
