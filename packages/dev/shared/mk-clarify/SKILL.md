---
name: mk-clarify
description: Step 1 of /mk-feat — turn the developer's request into a short, testable requirements.md (business rules, acceptance criteria, scope, UI) after checking it against the knowledge tree.
kind: role
tier: 1
version: 1.4.2
---

# mk-clarify

## Read (R2)
1. `.maestrokit/knowledge/index.md` — search its keywords first, then the module notes the request touches (relevant sections only). Check that a note is not stale before trusting it: run `npx maestrokit stale <module>` once per flow; a stale note → read the code of the changed files and say so.
2. No matching note → `npx maestrokit where <name>` and `grep -l <keyword>` (file list only); open only the 2–3 best matches, never scan the project; write "not in the knowledge tree yet: <area>" in `requirements.md` §Open.
3. Code only to answer a specific question — not to design.
4. An unfinished spec for the same feature — reuse what is still true.

## Route first
- A bug in existing behavior (it should work and does not) → stop before `requirements.md`, say why in one line and recommend `/mk-fix` (`$mk-fix` on Codex); the developer picks **switch** or **keep** building.
- Switch: mark this spec `skipped`, delete its folder, run `/mk-fix` from step 1 with the same description in `bug.md` (from `/mk-feat-fast`: `/mk-fix-fast`; `$…` on Codex).
- Several features in one request → list them in dependency order, one line each; gate ① approves the list with the requirements; write it to `.maestrokit/backlog.md` and build the first one only.
- Backlog line: `- [ ] <feature> — <one line> (after: <feature> | none)`; `- [x]` once built. It holds only what the developer said, never a guessed detail.

## Think
- A business rule marked `(inferred)` is unconfirmed (read from code): ask the developer when the request depends on it.
- **Critique first:** contradictions with existing behavior or rules (`<module>.BR*`), gaps, vague words ("fast", "nice") — each with a recommendation.
- **Ambiguity scan:** inputs and their limits, errors (network, empty, invalid, no permission), offline, iOS vs Android differences, first launch vs returning user.
- Request over ~8 tasks? Propose slices; this flow takes the first.

## UI (only for a UI request)
Only when the request adds or changes what the user sees (a new screen, layout, a component, UI states) or comes with a UI (screenshot, design file, link to a design, "like screen X"); a sent UI is the design source, followed exactly. Otherwise (logic, data, API, a calculation, a refactor) no `## UI`, even in an app with screens; unsure → ask once (default: no `## UI`).
Screens and navigation · states (loading, empty, error, success) · inputs, validation · design source (missing → ask) · accessibility labels · dark mode.

## Ask
Before the first round, list the unclear points, numbered. Ask in rounds of ≤ 5 questions, no total cap; a later round opens with how many points remain and asks only what remains and what the answers raised. Each question changes code or an AC and has options, a recommendation and a default ("as recommended" accepts all). Never ask what the knowledge tree or code answers.
After every round check the answers again: an answer can open new points. Run the ambiguity scan together with this check. Go on asking until nothing blocks. Keep the answers in the chat while something blocks; write no requirements or plan until nothing does, then write them all.
`## Open` holds an assumption only when the developer said to go on without an answer, or for a choice that changes no AC; it is shown at gate ①.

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
## UI   (only for a UI request or a sent UI)
Screens · states · navigation · design source
## Open
- NEEDS-CONFIRMATION: …
```
Every BR has ≥ 1 AC; every AC can be checked by a test or a manual step. No design here (files, functions): that is `mk-plan`.
Gate ①: show the goal, scope, every AC in one short line, critique points and open items.
