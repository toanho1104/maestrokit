---
name: mk-knowledge
description: The knowledge tree in .maestrokit/knowledge/ — how to look things up in it, and step 6 of /mk-feat and /mk-fix, which keeps it true for the modules a flow touched (index, structure, module notes with sources and shas).
kind: role
tier: 1
version: 1.7.0
---

# mk-knowledge

The tree lives only on the developer's machine (`.maestrokit/` is hidden from git) and grows a little with every flow: only modules a flow touched get notes.

## Files
- `index.md` (≤ 60 lines): module → one-line purpose → feature keywords (the words a request would use) → entry path → note. Over 60 lines → split into `index.md` (areas + their keywords) and `areas/<area>.md` (that area's module rows).
- `structure.md` (≤ 40 lines): placement map (kind of file → folder, naming), the test-setup answer and `Libraries:` (one answer per common problem, e.g. `forms: react-hook-form + zod` or `forms: none (declined)`).
- `modules/<module>.md` (≤ 80 lines):
```
# <module>
Purpose: <one line>
## Flows
1. <entry> → <step> → <result>
## Business rules
- <module>.BR1 …
- <module>.BR2 … (inferred)   ← read from code, not confirmed yet
## Files
| File | Does |
## Sources
written_at_commit: <sha or "no git">
| File | sha |   ← git blob sha (`git hash-object <file>`, first 12 hex)
```

## Shared
`index.md` ends with `## Shared`: at most 10 lines, one per helper or file many modules use, picked from `npx maestrokit map --top 20` (`formatMoney — VND price text, used by every price screen`). Reuse these before writing a new helper.

## Learn (/mk-learn)
- Read a module from its entry files and exports only; `npx maestrokit where <name>` shows who uses an export. Open more only to answer a question the note needs.
- Business rules read from code get `(inferred)`; Flows and Files are facts from the code and need no marker.
- A module with more than ~40 files → propose a split at the gate.

## Lookup (R2)
Start with `npx maestrokit stale <modules the task touches>` (0 AI tokens; plain `stale` when they are not known yet): it compares the notes' sha column with the files and lists, per module:
- `CHANGED` → `git diff <written_at_commit> -- <file>` shows what moved; re-read that part.
- `MISSING` → the file is gone; find where it went (`npx maestrokit where <export>`).
- `DEP-CHANGED` → a file it imports changed; check the parts that use it.
- `NEW` → a file next to the module's files that no note lists yet; read it if the task touches it.

Then: index (search its keywords) → the module note's section → `npx maestrokit where <name>` (where it is exported, who imports it) → read the code. Without git, `stale` still works; re-read the CHANGED files.
Trust the code, then fix the note in step 6.

## Update (step 6)
A rule marked `(inferred)` that a gate confirmed: drop the marker; a gate that contradicted it: fix the rule.
In `/mk-fix`: update a note only when the fix changed behavior or a business rule; a note the bug proved wrong is fixed.
Write from `## Knowledge notes` in `status.md` and `git diff --stat <base>`; open a changed file only when the notes are not enough.
1. For each module the diff touched: update Purpose, Flows, Business rules and Files only where they changed; a new module → a new note and an index row.
2. Recompute the Sources table; set `written_at_commit` to the current `git rev-parse --short HEAD`.
3. First flow: write the `structure.md` approved at gate ②. Every flow: add the gate ② library answers to `Libraries:`.
4. Keep the limits: cut old detail before adding. No copies of code — only what a reader needs to find it.
5. The tree is never part of the suggested commit.
