# Layouts — read before a plan, a spec summary or a report

Four fixed layouts. Section titles are written in the chat language; an empty section is left out. Never reorder them.

## Question round
1. How many points remain (one line).
2. The questions, numbered; each with its options and your recommendation first.
3. Next (below).

## Plan table
| Part | State | Points to ask |
- Part: a plain name. State: `draft`, `ready`, `done` or `stopped`. Points to ask: "4 points to ask" (an estimate) or "none".
- One line says which part was fully asked about and that the others are asked before they start.
- Next.

## Spec summary
- **What you will see** — the screens and what the user does, in plain words.
- **Chosen for you** — what you chose (name, wording, colours, icon), one line each.
- **Technical** — at most 3 lines.
- **Needs your permission** — new libraries, installs, where the code is kept (git, a restore point after every part). The user's yes covers only these.
- Next.

## Report
- **Done** — what changed for the user, assumptions first; which ACs pass (command, exit code); anything not run → `⚠ NOT VERIFIED`.
- **How to try** — the exact steps or commands.
- **Minutes** since `Started:` in `status.md`, and whether it was a full or a fast run. The small UI fast path (quick fix, no `status.md`) gives no time.
- **Restore point** — the short sha of the part commit.
- A chain: one row per part (part · state · minutes · commit), then **Errors**: for each stopped part, its error in one line and the part that was skipped because of it.
- Follow-ups. Next.

## Next (the last section of every layout)
2–4 things the user can do now, each with the phrase to type, in the chat language. The recommended one comes first, with its reason in a few words.
Example: "1. Analyse the next part — type: 'next part' (recommended: its questions are still open). 2. Run this part — type: 'run it'."
