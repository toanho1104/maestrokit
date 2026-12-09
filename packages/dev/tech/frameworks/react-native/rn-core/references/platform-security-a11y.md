# rn-core — platform, security, accessibility reference

## Platform differences (RN-05)
- Small differences: `Platform.select({ ios: …, android: … })`, or `Platform.OS` checks.
- Large differences: separate `Component.ios.tsx` / `Component.android.tsx` with the same props type.
- Safe area: use the project's safe-area provider/hook (commonly `react-native-safe-area-context`).
- Keyboard: forms must stay visible when the keyboard opens (`KeyboardAvoidingView` with a per-platform `behavior`, or the project's helper).
- Android back button: screens with unsaved input should confirm before leaving (follow `ux-patterns.md`).

## Security (RN-08)
- Tokens and refresh tokens: secure storage only (Keychain on iOS / Keystore-backed on Android, via the project's library, e.g. react-native-keychain or expo-secure-store).
- Plain key-value storage (AsyncStorage, MMKV without encryption) is for non-sensitive data. MMKV supports optional encryption, but keys stored in code are not secrets.
- Never log tokens, passwords, or personal data, and never put them in crash reports or analytics.
- Env values bundled into the app are public. Never put API secrets there.

## Accessibility (RN-09)
- Buttons/links: `accessibilityRole="button" | "link"` and an `accessibilityLabel` when the visible text is not enough (icon buttons).
- Expose state: `accessibilityState={{ disabled, selected, checked }}`.
- Images that carry meaning: `accessibilityLabel`; decorative images: hidden from accessibility.
- Touch target ≥ 44×44 pt (iOS guideline) / 48×48 dp (Android); use `hitSlop` when the visual is smaller.
- These props also make components testable by role (`rn-testing` RT-02).
