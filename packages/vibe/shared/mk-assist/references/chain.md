# Chain — read at a go for more than one part

A chain runs several `ready` parts one after another with no talk between them. It is kept in `.maestrokit/run.md`, so a cancelled or out-of-tokens run can resume.

## run.md
```
Tester: yes | no
Started: <ISO 8601>
Next: <part> — <what> — read: <files>
| Part | State | Minutes | Commit | Note |
```
One row per chosen part, in plan order. State: `todo` · `in-progress` · `done` · `stopped` · `skipped`. Rewrite `Next:` after every part and every step. The user says stop → add `Paused: <time>`; "continue" → run `npx maestrokit-vibe log --resumed` first: it adds `Resumed:` and removes the `Paused:` line.
The next chain overwrites the file; it stays after the report as the record of the last chain.

## Each part
- Its own spec folder, `status.md`, `close-check` and commit, as in a single run.
- Before a part starts, check the file paths of its spec against the tree the earlier parts changed; a changed path → fix the spec (the ACs stay as they are).
- The first part of a new app creates `.maestrokit/plan.md` and a notes file before `close-check` needs them. Its tester writes the tests after the developer has made the scaffold.
- No question and no chat report between parts. At most 3 lines per part go to `run.md` (Note column).

## A part that fails
After 2 fix rounds it still fails:
1. Write the error under `## Errors` in its `status.md`: the check, 1–3 output lines, what was tried.
2. Commit the work as `<part> (stopped)`, then undo it with `git revert --no-edit` — the only two git writes this needs; the attempt stays in history.
3. Set its `C5` row and its plan row to `stopped`, its `run.md` row to `stopped`. The chain goes on.
4. A later part whose spec builds on a stopped part is `skipped`: its `run.md` row says so, its plan row stays `ready`.

## The chain ends early only when
- the untouched app fails its checks (the baseline),
- an install it needs has no network,
- a secret-looking file is about to be committed, or the git identity is missing at the commit.
Then write the cause and `Paused: <time>` in `run.md`, then tell the user.

## Report and progress
One report at the end (`.maestrokit/steps/mk-assist/references/layouts.md`): one row per part, then Errors. The task list shows one entry per finished part ("Part 2/8 · <plain name> — done"), the phases of the running part under "Part 3/8 · <plain name>", and one entry for the waiting parts.
