---
name: mk-clarify
description: Step 1 of /mk-feat — turn the developer's request into a short, testable requirements.md (business rules, acceptance criteria, scope, UI) after checking it against the knowledge tree.
kind: role
tier: 1
version: 1.3.0
---

# mk-clarify

## Read (R2)
1. `.maestrokit/knowledge/index.md` — search its keywords first, then the module notes the request touches (relevant sections only).
2. No matching note → keyword lookup: `npx maestrokit where <name>` and `grep -l <keyword>` (file list only); open only the 2–3 best matches, never scan the project, and write "not in the knowledge tree yet: <area>" in `requirements.md` §Open.
3. Code only to answer a specific question (does it exist, what does it return) — not to design.
4. An unfinished spec for the same feature (when continuing) — reuse what is still true.

## Route first
- A bug in existing behavior (it should work and does not) → stop before `requirements.md`, say why in one line and recommend `/mk-fix` (`$mk-fix` on Codex); the developer picks **switch** or **keep** building.
- Switch: mark this spec `skipped`, delete its folder, then run `/mk-fix` from step 1 with the same description in `bug.md` (from `/mk-feat-notest`: `/mk-fix-notest`; `$…` on Codex).
- Several features in one request → list them in dependency order, one line each; gate ① approves the list with the requirements; write it to `.maestrokit/backlog.md` and build the first one only.
- Backlog line: `- [ ] <feature> — <one line> (after: <feature> | none)`; `- [x]` once built.

## Think
- A business rule marked `(inferred)` is unconfirmed (read from code): ask the developer when the request depends on it.
- **Critique first:** contradictions with existing behavior or business rules (`<module>.BR*`), gaps, vague words ("fast", "nice") — each with a recommendation.
- **Ambiguity scan:** inputs and their limits, errors (network, empty, invalid, no permission), offline, iOS vs Android differences, first launch vs returning user.
- Request too big (more than ~8 tasks)? Propose slices; this flow takes the first one.

## UI (when the feature has screens)
Screens and where they sit in the navigation · states per screen: loading, empty, error, success · inputs, validation messages, keyboard · design source (Figma link, screenshot, or "follow the existing screens") — missing → ask · accessibility labels · dark mode if the app has it.

## Ask
Ask in rounds of ≤ 5 questions, ≤ 17 in total; each round's questions change code or an AC and have options, a recommendation and a default ("as recommended" accepts all). Never ask what the knowledge tree or code answers. A later round only asks what the answers raised; stop when nothing blocks. Still unclear → `## Open` with the assumption taken, shown at gate ①. Write the answers into `requirements.md` at once.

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
Gate ①: show the goal, scope, every AC in one short line, critique points and open items.
