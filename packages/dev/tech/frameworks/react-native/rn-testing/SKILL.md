---
name: rn-testing
description: How to write React Native tests with Jest + React Native Testing Library (queries, user events, async, mocks, traceability). Used by mk-tester to write and check tests; the main agent reads it to understand them.
kind: core
tier: 2
version: 1.2.1
detect:
  - { manifest: package.json, dependency: react-native }
frameworks: [react-native]
libraries: ["@testing-library/react-native", jest]
inspired_by: [React Native Testing Library docs 14.x (MIT)]
---

# rn-testing

**Project first.** Use the project's test setup, helpers (custom `render`, providers) and mocking style. The commands come from `.maestrokit/config.yml` `commands:` and `package.json` scripts.

## Rules
- **RT-01 Test behavior, not internals.** Assert what the user sees and does. Do not assert on state variables, hook internals or private function names.
- **RT-02 Query priority.**
  1. `getByRole(role, { name })`;
  2. label / placeholder / display value;
  3. `getByText`;
  4. `getByTestId`, only when nothing else works.

  Use `getBy` for one match, `getAllBy` for lists, `findBy` for async results, and `queryBy` only to assert absence.
- **RT-03 User events.** Prefer `userEvent` over `fireEvent`: `const user = userEvent.setup(); await user.press(button); await user.type(input, 'abc');`. `type` appends to existing text; call `clear` first to replace it.
- **RT-04 Async.** Use `await screen.findBy…`, not `waitFor` + `getBy…`. A `waitFor` callback holds one assertion and no side effects.
- **RT-05 No manual wrapping.** Do not wrap `render`, `fireEvent` or `userEvent` in `act`. Do not call `cleanup()`. Query through `screen`.
- **RT-06 RNTL matchers.** Use matchers like `toBeOnTheScreen()`, `toBeDisabled()`, `toHaveTextContent()`. Do not inspect props directly.
- **RT-07 Mock at boundaries.**
  - Mock the network or API layer and native modules the way the project already does.
  - Never mock the unit under test.
  - Reset mocks between tests.
- **RT-08 Traceable names.** Each test name starts with its AC or TC ID: `it('AC2: shows email error and does not call API', …)`.
- **RT-09 Tests belong to mk-tester.** The main agent never edits, skips or weakens them (mk-rules R4). A test that looks wrong → `TEST-DISPUTE` in `status.md`.
- **RT-10 Expo projects** use the `jest-expo` preset (per platform projects if the app targets web); Expo Router screens are tested with `expo-router/testing-library` `renderRouter`; native-only Expo modules are mocked at the project's wrapper module.
- **RT-11 Levels and placement.** Pure logic → unit test; hooks via `renderHook`; screens → component test. Tests sit next to the code as `<name>.test.ts(x)` unless `structure.md` says otherwise. Code with iOS / Android branches (`Platform.OS`, `.ios.tsx` / `.android.tsx`) gets a test per branch.

## Quick checks before handoff
- [ ] No `getByTestId` where a role or text query works
- [ ] No `act(...)` around render or events; no manual `cleanup()`
- [ ] Every test name carries an AC/TC ID
- [ ] No `@ts-ignore`, `eslint-disable`, `any`, `.only` or `.skip` in tests
- [ ] Related tests pass: `test_related` from `.maestrokit/config.yml` `commands:`

## References (open only when needed)
- `references/examples.md`: a login form test, mocking an API hook, testing a custom hook.
