# rn-core — performance reference

Source: callstackincubator/agent-skills `react-native-best-practices` (MIT), read 2026-11-25. Its priority order: FPS & re-renders (CRITICAL) · bundle size (CRITICAL) · time-to-interactive (HIGH) · native performance (HIGH) · memory (MEDIUM-HIGH) · animations (MEDIUM).

## Workflow
Measure → optimize → re-measure → validate. If the metric did not improve, revert and try the next fix. Never optimize speculatively (RN-03).

## Lists
- Long or unknown-length lists: `FlatList` / `FlashList` / Legend List instead of `ScrollView`.
- FlashList v2 no longer needs `estimatedItemSize`. Do not flag it as missing.
- Keep `renderItem` light and move heavy work out of it.

## Re-renders
- Profile first (React DevTools; Metro `j` opens it).
- Cascading re-renders shown by profiling: consider the React Compiler or memoization.
- Broad store or context updates shown by profiling: use narrower subscriptions (selectors / atomic state).
- For expensive derived values that block input, use `useDeferredValue`.

## Startup / bundle
- Import directly from source; avoid barrel imports.
- Measure the release bundle: `npx react-native bundle --dev false --minify true …` plus `source-map-explorer`.
- Measure cold starts only.
- Use native navigation primitives (react-native-screens).

## Memory
- Clean up subscriptions, timers and listeners (RN-04).
- Cancel in-flight requests on unmount.
- Watch for closures that capture large objects in long-lived listeners.

## Native
- Prefer async over sync native (Turbo Module) methods on hot paths.
- Run heavy native work on background threads.
