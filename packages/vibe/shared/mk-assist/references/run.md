# Run — read at a go, before C0

The run of a part, from the folder to the report.

## The run
1. Folder `.maestrokit/specs/<date>-<slug>/`: `spec.md` (template: `.maestrokit/steps/mk-assist/references/spec.md`) and `status.md`: first lines `Base: <sha>` (after the save commit, see Save work before a part), `Started: <ISO 8601>`, `Decisions at start: <IDs>`, then `Next: <step> — <what> — read: <files>`, the step table `| Step | Who | State |` (steps C0–C5 as `mk-rules` defines them), `## Knowledge notes`, `## Log` (one line per step: time · step · result). Rewrite `Next:` after every step and add its log line with `npx maestrokit-vibe log <step> <result…>`: the tool writes the time from the clock, so never write a log line by hand, never estimate a time or write one later out of order. Add knowledge lines under the existing heading, never write it again. State is one of `todo`, `in-progress`, `done`, `waiting` (for the user), `blocked`, `paused`; the flow guard reads them (it stops you ending a turn mid-step). Set `in-progress` before a step starts and `done` when it ends.
2. `npx maestrokit-vibe verify --save-baseline`; then, with the tester, agent `mk-tester` writes failing tests from the ACs (the first "create the app" part: after the developer made the scaffold).
3. The developer (agent `mk-developer`) codes until green; the tester verifies; a FAIL goes back (max 2 rounds, then ask the user, or in a chain stop the part).
Fast run (no tester): write the spec, no tester rows in the `status.md` step table, the developer runs `verify` and the existing tests; you review the diff, then close-check and the part commit run as usual; the report says "fast run, no new tests".
4. Review the diff against `spec.md`, update the knowledge tree and notes (the first part creates `plan.md` and a notes file first), run `npx maestrokit-vibe close-check` (must exit 0), then report (`.maestrokit/steps/mk-assist/references/layouts.md`).
Resume (a new session, a compaction, "continue"): run `npx maestrokit-vibe log --resumed` first (it writes `Resumed:` in `status.md`, and in `run.md` for a chain), then read `run.md` `Next:` if there is a chain, then the part's `status.md` `Next:`; a step `in-progress` is done again from its start.

## Save work before a part
No commit yet (`git rev-parse HEAD` fails) → first `git commit --allow-empty -m "Start"`; identity missing → tell the user to run `git config user.name "Your Name"` and `git config user.email "you@example.com"`, never set them yourself. Uncommitted changes outside `.maestrokit/` before `Base:` → one commit `Save work before <part>` (`git add -A`).

## Progress list
Show the phases in your own live task list tool, one entry per phase, in the chat language, each naming who works: assistant — design (only when the spec is not written yet), tester — tests, developer — code, tester — check, assistant — review and report. Update each status as the work moves; never write the list as text in the chat. Only one in progress at a time, in step with `status.md`. After you answer a user message during a run, update the list again. A fast run or the fast path lists no tester phases. A chain: one list (see `.maestrokit/steps/mk-assist/references/chain.md`).

## End of every part
The gate: a run → `npx maestrokit-vibe close-check` exits 0; the fast path → `verify` exits 0. Then:
1. `npx maestrokit-vibe skills add --suggested`.
2. `git status`: name big or secret-looking files (`.env*`, keys) and ask once before committing them. The developer owns `.gitignore` (mk-new-app); you never write it.
3. Commit: `git add -A`, then `git commit -m "<one-line message>"` — plain words naming what changed for the user, no AI trailers, the user's own identity (missing → the two `git config` lines above).
4. The report gives the restore point: the short sha.

## Report
Plain words, in the chat language, as `.maestrokit/steps/mk-assist/references/layouts.md` says: what changed, how to try it.
