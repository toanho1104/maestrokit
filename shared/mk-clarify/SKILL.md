---
name: mk-clarify
description: Step 1 of /mk-feat — turn the developer's request into a short, testable requirements.md (business rules, acceptance criteria, scope, UI) after checking it against the knowledge tree.
kind: role
tier: 1
version: 1.0.0
---

# mk-clarify

## Read (R2)
1. `.maestrokit/knowledge/index.md`, then the module notes the request touches (relevant sections only).
2. The code entry points those notes name — only to understand what exists, not to design.
3. An unfinished spec for the same feature (when continuing) — reuse what is still true.

## Think
- **Critique first:** contradictions with existing behavior or business rules (`<module>.BR*`), gaps, vague words ("fast", "nice") — each with a recommendation.
- **Ambiguity scan:** inputs and their limits, errors (network, empty, invalid, no permission), offline, iOS vs Android differences, first launch vs returning user.
- Request too big (more than ~8 tasks)? Propose slices; this flow takes the first one.

## UI (when the feature has screens)
Screens and where they sit in the navigation · states per screen: loading, empty, error, success · inputs, validation messages, keyboard · design source (Figma link, screenshot, or "follow the existing screens") — missing → ask · accessibility labels · dark mode if the app has it.

## Ask
One batch of ≤ 5 questions, each with options, a recommendation and a default. Write the answers into `requirements.md` at once.

## requirements.md (≤ 60 lines)
```
# <feature> — requirements
Goal: <one line>
## Scope
In: … · Out: … (→ follow-up)
## Business rules
- BR1 …
## Acceptance criteria
- AC1 (BR1) Given … When … Then …
## UI
Screens · states · navigation · design source
## Open
- NEEDS-CONFIRMATION: …
```
Every BR has ≥ 1 AC; every AC can be checked by a test or a manual step. No design here (files, functions): that is `mk-plan`.
Gate ①: show the goal, scope, BR/AC counts, critique points and open items.
