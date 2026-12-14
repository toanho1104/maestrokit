---
name: mk-new-app
description: The first part for a folder with no app — choose the stack (web app with Next.js, Expo or Flutter for a phone, or another) with the user (options for costly choices), create the app, then suggested skills, the learn step, the project commands and the foundation part that follows.
kind: role
tier: 1
version: 1.5.0
---

<!-- Scaffold commands: read at the time from the official docs, never from memory — Expo: https://docs.expo.dev (create-expo-app, TypeScript default template), Flutter: https://docs.flutter.dev (create a new app), Next.js: https://nextjs.org/docs (installation and the CLI page). -->
# mk-new-app

Used by the assistant when the folder has no app: no `package.json` and no `pubspec.yaml` (ignore `.maestrokit/`, `.claude/`, `.codex/`, `AGENTS.md`, `.git`). The first part is then "create the app"; the run still applies (spec, developer, close-check). The developer scaffolds first; the tester, when the user wants one (recommended for a first app), writes its tests after the scaffold exists.

## Choose
- Each choice that is costly to undo gets 2–3 options in plain words: web or phone, the framework, where the data lives, sign-in.
- Each option says what it gives and costs for this idea, then you give your recommendation with its reason.
- Name a framework with one plain line saying what it is (e.g. "Next.js: builds websites and web apps with React").
- Next.js (web), Expo (React Native, phone) and Flutter (phone) are the stacks with shipped skills: they come with skills already written.
- Any other stack is allowed: tell the user plainly that its skills will be written for the project (`mk-stack-skill`).
- A stack the user names is taken as given: no options for it.
- The assistant reads the current official "create a new app" page (docs.expo.dev, docs.flutter.dev or nextjs.org) while it writes the spec and puts the exact command and the page URL under `## Inputs`: the developer has no web access.
- The user's idea of the app goes into `## Inputs` too; the first part builds only the empty app that starts, not the foundation or a feature.
- The foundation part follows the empty app, then the features. When the plan of a new app is written, read `.maestrokit/steps/mk-new-app/references/foundation.md`.

## Scaffold (the developer)
1. Use the scaffold command under the spec's `## Inputs` (the assistant read it from the official docs and put the page URL beside it). Never one from memory. No command there → `NEEDS-CONFIRMATION: scaffold command` in `status.md`, return `blocked`.
   The scaffold must not wait for typed answers: use the flags the CLI page lists so it runs non-interactive, and `--help` once when unsure.
2. Scaffold into the current folder, not a sub-folder. Keep `.maestrokit/`, `.claude/`, `.codex/` and the maestrokit block of `AGENTS.md` untouched: if the tool refuses a non-empty folder, scaffold in a temp folder outside the project and move the files in, never delete or overwrite those folders or that block. A scaffold's own `AGENTS.md` must never replace or drop the maestrokit block: do not generate it (the stack skill already points to the version-matched docs).
3. The developer makes sure a `.gitignore` exists (the scaffold's own; else one written for the stack) so the part commit holds no junk. The assistant never writes it.
4. The app must start: run the stack's own check (install, typecheck or analyze) and show the exit code.

## After the scaffold
1. `npx maestrokit-vibe skills add --suggested` (the assistant runs it now, not only at the end of the part, so the stack skills are there for the next parts).
2. Run the learn step (`.maestrokit/steps/mk-learn/SKILL.md`), which fills the knowledge index.
3. Write `commands:` (typecheck, lint, test) in `.maestrokit/config.yml` with the commands the new project really has; a missing one stays empty, never invented.

## Report (plain words)
How to open it: Expo → run the start command from the docs, scan the QR code with Expo Go; Flutter → `flutter run` (device or emulator); Next.js web app → start the project's dev script and open the address it prints in the output (no fixed port). Say what was created and the restore point (short sha).
