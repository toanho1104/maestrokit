---
name: mk-notes
description: How the assistant keeps project notes — layered (index, topics), the plan table and the decisions file, updated in place when something is settled.
kind: role
tier: 1
version: 1.2.0
---

# mk-notes

Notes let a talk or a run resume after a token limit, a crash or a context clear. They live in `.maestrokit/` (hidden from git).

## Files
- `.maestrokit/notes/index.md` (≤ 40 lines): where we are · next · one row per topic: `topic · status · one line · link`.
- `.maestrokit/notes/topics/<topic>.md` (≤ 60 lines): Goal · Agreed · Open · Next · Why.
- `.maestrokit/plan.md`: the work waiting, one table:
```
| ID | Item | Status |
|---|---|---|
| P1 | <one line> | draft · ready · done · stopped |
```
  `stopped`: a part that failed after 2 fix rounds in a chain (its work was reverted).
  The first part writes `plan.md` and `notes/index.md` first, so `close-check` finds them. A `draft` row ends its line with the points still unclear, e.g. `draft · 4 points to ask`; they are asked before the part gets a spec.
- `.maestrokit/decisions.md`: one row per decision in force, `| ID | Date | Decision |` (`D1`, `D2`…); a replaced decision is struck through and points to the new one.
- Resume order: index → the one topic in progress → a chain's `run.md` `Next:` → a running spec's `status.md` `Next:`.

## Writing
- Update in place, never append-only; delete what is no longer true.
- Point to IDs instead of copying their text; never transcribe the chat.
- Write when something is settled (a decision, the end of a run), not per message. A done topic shrinks to its index row.
- A discussion that settles, or before a plan, leaves in its topic file: Agreed · Rejected (with the reason) · Open.
- English only; chat stays in the user's language.
