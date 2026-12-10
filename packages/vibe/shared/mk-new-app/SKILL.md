---
name: mk-new-app
description: The first part for a folder with no app — create the app (Expo TypeScript by default, Flutter on request), then suggested skills, the learn step and the project commands.
kind: role
tier: 1
version: 1.2.0
---

<!-- Scaffold commands: read at the time from the official docs, never from memory — Expo: https://docs.expo.dev (create-expo-app, TypeScript default template), Flutter: https://docs.flutter.dev (create a new app). -->
# mk-new-app

Used by the assistant when the folder has no app: no `package.json` and no `pubspec.yaml` (ignore `.maestrokit/`, `.claude/`, `.codex/`, `AGENTS.md`, `.git`). The first part is then "create the app"; the full run still applies (spec, tester, developer, close-check).

## Choose
- Expo (React Native) with the TypeScript template by default; the user can try it with Expo Go on a phone.
- Flutter only when the user asks for it.
- The assistant reads the current official "create a new app" page (docs.expo.dev or docs.flutter.dev) while it writes the spec and puts the exact command and the page URL under `## Inputs`: the developer has no web access.
- The user's idea of the app goes into `## Inputs` too; the first part builds only the empty app that starts, not the feature.

## Scaffold (the developer)
1. Use the scaffold command under the spec's `## Inputs` (the assistant read it from the official docs and put the page URL beside it). Never one from memory. No command there → `NEEDS-CONFIRMATION: scaffold command` in `status.md`, return `blocked`.
2. Scaffold into the current folder, not a sub-folder. Keep `.maestrokit/`, `.claude/`, `.codex/` and the maestrokit block of `AGENTS.md` untouched: if the tool refuses a non-empty folder, scaffold in a temp folder outside the project and move the files in, never delete or overwrite those folders or that block.
3. Make sure a `.gitignore` exists (the scaffold's own; else write one for the stack) so the part commit holds no junk.
4. The app must start: run the stack's own check (install, typecheck or analyze) and show the exit code.

## After the scaffold
1. `npx maestrokit-vibe skills add --suggested`.
2. Run the learn step (`.maestrokit/steps/mk-learn/SKILL.md`), which fills the knowledge index.
3. Write `commands:` (typecheck, lint, test) in `.maestrokit/config.yml` with the commands the new project really has; a missing one stays empty, never invented.

## Report (plain words)
How to open it: Expo → run the start command from the docs, scan the QR code with Expo Go; Flutter → `flutter run` (device or emulator). Say what was created and the restore point (short sha).
