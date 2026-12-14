# Layouts — read before a plan, a spec summary or a report

Three fixed layouts: the plan table, the spec summary and the report. Section titles are written in the chat language; an empty section is left out. Never reorder them.

## Question round
Only one line is fixed: how many points remain. The questions follow as `asking.md` says.

## Plan table
| Part | State | Points to ask |
- Part: a plain name. State: `draft`, `ready`, `done` or `stopped`. Points to ask: "4 points to ask" (an estimate) or "none".
- One line says which part was fully asked about and that the others are asked before they start.
- Next, when it applies.

## Spec summary
- **What you will see** — the screens and what the user does, in plain words.
- **Chosen for you** — what you chose (name, wording, colours, icon), one line each.
- **Technical** — at most 3 lines by default; no cap when the user asks for the technical detail.
- **Needs your permission** — new libraries, installs, where the code is kept (git, a restore point after every part). The user's yes covers only these.
- Next, when it applies.

## Report
- **Done** — what changed for the user, assumptions first; which ACs pass (command, exit code); anything not run → `⚠ NOT VERIFIED`.
- **How to try** — the exact steps or commands.
- **Minutes** since `Started:` in `status.md`, from `npx maestrokit-vibe minutes` (working time only: a break before `Resumed:` is left out). When `interrupted` is not 0 the report says the run was interrupted once (or n times). Say whether it was a full or a fast run. The small UI fast path (quick fix, no `status.md`) gives no time.
- **Restore point** — the short sha of the part commit.
- A chain: one row per part (part · state · minutes · commit), then **Errors**: for each stopped part, its error in one line and the part that was skipped because of it.
- Follow-ups. Next, when it applies.

## Next
Written only when the user has two or more real choices, or must type a go phrase. It is not the last section of every answer.
Then 2–4 things the user can do now, each with the phrase to type, in the chat language. The recommended one comes first, with its reason in a few words.
Example: "1. Analyse the next part — type: 'next part' (recommended: its questions are still open). 2. Run this part — type: 'run it'."
