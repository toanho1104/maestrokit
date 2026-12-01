---
name: rn-core
description: Core React Native rules (components, lists, effects, platforms, theming, screen states, security, accessibility, startup). Project conventions win; these are defaults.
kind: core
tier: 2
version: 1.1.0
frameworks: [react-native]
libraries: [react-native]
inspired_by: [callstackincubator/agent-skills react-native-best-practices (MIT), expo/skills native-ui + data-fetching (MIT)]
---

# rn-core

**Project first.** `.maestrokit/knowledge/structure.md`, the design system and the existing code patterns win. Expo-only rules (`expo/fetch`, Expo Router, `EXPO_PUBLIC_*`) live in the `expo` skill, not here.

## Rules
- **RN-01 Components.** Use function components and hooks. All text goes inside `<Text>`.
- **RN-02 Long lists are virtualized.** For long or unknown-length data use `FlatList` / `FlashList` (whatever the project uses), never `ScrollView` + `map`. Give items stable keys.
- **RN-03 Measure before optimizing.** Do not add `useMemo`, `useCallback`, `React.memo` or state restructuring without a measured render or FPS problem. Correctness first.
- **RN-04 Clean up effects.** Every `useEffect` that subscribes, sets timers or listeners, or starts a request must clean up: unsubscribe, clear, and cancel (e.g. `AbortController`). This prevents leaks and state updates after unmount.
- **RN-05 Platforms.**
  - Handle iOS/Android differences with `Platform.select` or `.ios.tsx` / `.android.tsx` files.
  - Always respect the safe area and the keyboard (`KeyboardAvoidingView` or the project's helper).
- **RN-06 Theme only.** Colors, spacing, radii and font sizes come from the theme or design-system tokens. No hard-coded values.
- **RN-07 Screen states.**
  - Loading ≠ empty ≠ error.
  - When a refresh fails, keep the old data and show a non-blocking error with retry.
  - While submitting, disable the action and keep the user's input if it fails.
- **RN-08 (safety) Security.**
  - Tokens and secrets go only in secure storage (Keychain / SecureStore, as the project uses). Never put them in AsyncStorage, plain MMKV, logs or analytics.
  - No secrets in env values bundled into the app.
- **RN-09 Accessibility.**
  - Touchable elements have `accessibilityRole` and an accessible label.
  - Touch targets are large enough.
  - State is exposed (`accessibilityState`) where it changes (disabled, selected).
- **RN-10 Startup.** Import from the module directly; avoid barrel `index.ts` re-exports on startup paths.
- **RN-11 (safety) Native changes need approval.** Do not add native libraries or edit `ios/` / `android/` config unless the approved task says so; these need pod install and a rebuild (R-SAFE-03).

## Common choices
Used by `mk-plan` §Library choices: an installed library for the problem always wins; otherwise offer the recommendation at gate ②.
| Problem | Recommended when none installed | No library is fine when |
|---|---|---|
| Forms + validation | `react-hook-form` + `zod` | 1–2 fields, no validation rules |
| Server data / API calls | `@tanstack/react-query` + `fetch` (`axios` if installed) | one request, no cache or refetch |
| Global client state | `zustand` (`redux` / RTK if installed) | 1–2 values → React context |
| Local storage (not secret) | `@react-native-async-storage/async-storage` (`react-native-mmkv` with dev builds, when speed matters) | — |
| Secrets, tokens | Expo `expo-secure-store` · bare `react-native-keychain` | never (RN-08) |
| Navigation | Expo `expo-router` · bare `@react-navigation/native` | usually already installed |

## Quick checks before handoff
- [ ] No `ScrollView` + `map` over long data
- [ ] Every effect with a subscription, timer or request cleans up
- [ ] No hard-coded colors or sizes; tokens only
- [ ] Loading, empty and error states handled where data loads
- [ ] No token or secret outside secure storage; nothing sensitive logged
- [ ] Interactive elements have role + label

## References (open only when needed)
- `references/performance.md`: lists, re-renders, startup, memory (from Callstack priorities).
- `references/platform-security-a11y.md`: platform differences, secure storage, accessibility details.
