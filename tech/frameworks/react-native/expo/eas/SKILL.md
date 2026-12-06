---
name: eas
description: EAS Build, Submit and Update rules for Expo projects — eas.json profiles, runtime version and channel compatibility, when an OTA update is allowed, versioning, secrets, and the approval rule for anything that publishes. Project conventions win; safety rules are fixed.
kind: core
tier: 2
version: 1.2.0
detect:
  - { manifest: package.json, dependency: expo }
frameworks: [react-native]
variant: expo
inspired_by: [expo/skills eas-update, eas-app-stores, expo-dev-client (MIT)]
---

# eas

## Rules
- **EA-01 (safety) Publishing is outbound and irreversible for users.** `eas build`, `eas submit` and `eas update` change remote state; agents never run them (mk-rules R6). Prepare the command and the checklist; the developer runs it.
- **EA-02 Profiles in `eas.json`:** `development` (dev client), `preview` (internal testers), `production`; each with its `channel`. Changes to profiles are design decisions.
- **EA-03 Model:** a **build** embeds native code, a runtime version and a channel; an **update** is a JS/asset bundle for one platform + runtime version; a **channel** points to a **branch**.
- **EA-04 OTA only when compatible:** JS, styles and bundled assets that the installed native runtime supports → update. Native code, config plugins, permissions, SDK upgrades → new build. Never change the runtime-version policy as a side fix.
- **EA-05 Release order:** publish to `preview` first, test on a preview build, then promote the same update to production per the documented flow; state channel, environment, platforms and message explicitly.
- **EA-06 Versions:** follow the project's versioning (`appVersionSource`, remote or local); build numbers are never edited by hand when auto-increment is configured.
- **EA-07 Secrets:** build-time secrets in EAS environment variables/secrets, never in `eas.json`, app config or the repo.
- **EA-08 Report checklist** for a release task: what changed (JS-only or native), runtime version, channel, the exact command, how to verify on device, rollback (republish previous update).

## Quick checks
- [ ] No EAS publish command run by an agent
- [ ] Native change → build, not update
- [ ] Channel / environment / platforms stated in the release checklist
