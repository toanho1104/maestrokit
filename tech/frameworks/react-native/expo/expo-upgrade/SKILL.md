---
name: expo-upgrade
description: How an Expo SDK upgrade is done as its own approved task — release notes per SDK, expo install --fix, prebuild for CNG, cache clean, deprecated packages, New Architecture, verification. Use only when the task is an SDK upgrade.
kind: core
tier: 2
version: 1.1.0
detect:
  - { manifest: package.json, dependency: expo }
frameworks: [react-native]
variant: expo
inspired_by: [expo/skills expo-upgrade (MIT)]
---

# expo-upgrade

## Rules
- **EU-01 Own task, approved at ②.** An SDK upgrade is never part of a feature or fix; it changes native code → new builds for every channel.
- **EU-02 One SDK at a time.** Read the changelog/breaking changes of each SDK between current and target; list them in `design.md` with what the project must change.
- **EU-03 Steps:** `npx expo install expo@<target>` → `npx expo install --fix` (aligns all Expo-managed packages) → resolve the remaining peer conflicts one by one → `npx expo-doctor`.
- **EU-04 CNG projects:** regenerate native projects (`npx expo prebuild --clean`) instead of patching them; bare projects apply the native diff from the upgrade guide and clear caches (Pods, Gradle, Metro).
- **EU-05 Deprecated or replaced packages** (per the SDK notes) are migrated in the same upgrade only if the old one stops working; otherwise listed as follow-ups.
- **EU-06 Patches** (`patch-package`) are re-checked: remove those fixed upstream, re-create the rest.
- **EU-07 New Architecture / Hermes changes:** check every native library in `package.json` for support before upgrading; unsupported ones block the upgrade (ask).
- **EU-08 Verify:** typecheck, full tests, `expo-doctor`, a development build on both platforms, a smoke checklist of main flows; record results in `review.md`.

## Quick checks
- [ ] Upgrade is the only change in the branch
- [ ] `expo install --fix` + `expo-doctor` clean
- [ ] Native projects regenerated (CNG) or native diff applied (bare); dev builds made
