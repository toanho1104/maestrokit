---
name: mk-knowledge
description: The knowledge tree in .maestrokit/knowledge/ — how to look things up in it, and how the assistant keeps it true for the modules a run touched (index, structure, module notes with sources and shas).
kind: role
tier: 1
version: 1.2.0
---

# mk-knowledge

The tree lives only on the user's machine (`.maestrokit/` is hidden from git) and grows a little with every run: only modules a run touched get notes.

## Files
- `index.md` (≤ 60 lines): a table `| Module | Purpose | Keywords | Entry | Note |` — one-line purpose, feature keywords (the words a request would use), entry path; the Note column holds the link to the module note or to `code-map/<folder>.md`. Over 60 lines → split into `index.md` (areas + keywords) and `areas/<area>.md`.
- `structure.md` (≤ 40 lines): placement map as a table `| Kind of file | Folder | Naming |` whose Folder cell holds backticked paths (`check-structure` reads that column), the test-setup answer and `Libraries:` (one answer per common problem, e.g. `forms: react-hook-form + zod`).
- `design-system.md` (≤ 40 lines, only with screens; first written by learn-shallow as a draft, or by the first UI part's new mode): `Tokens:` (names, where defined), `Components:` (name → path → use), `Patterns:` (screen skeleton, forms, feedback).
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
| `src/cart/total.ts` | 3f2a9c1b7d40 |
```

## Shared
`index.md` ends with `## Shared`: at most 10 lines, one per helper or file many modules use, picked from `npx maestrokit-vibe map --top 20`. Reuse these before writing a new helper.

## Lookup
Start with `npx maestrokit-vibe stale <modules the task touches>` (0 AI tokens; plain `stale` when unknown). Per module it lists:
- `CHANGED` → `git diff <written_at_commit> -- <file>` shows what moved; re-read that part.
- `MISSING` → the file is gone; find where it went (`npx maestrokit-vibe where <export>`).
- `DEP-CHANGED` → a file it imports changed; check the parts that use it.
- `NEW` → a source file (not a test) next to the module's files that no note lists; read it if the task touches it.

Then: index (search its keywords) → the module note's section → `code-map/<folder>.md` → `npx maestrokit-vibe where <name>` → the code. UI work also reads `design-system.md`. Trust the code, then fix the note.

## Close-check
`npx maestrokit-vibe close-check` prints `knowledge: NO-NOTE <file> — add it to a module note` for a source file the part changed that no note's Sources lists: add it to a module note. A part with nothing to record (config-only, say) writes `Knowledge: none — <reason>` in `status.md`; that turns the NO-NOTE lines off, not CHANGED or MISSING.

## Update (end of a run)
Write from `## Knowledge notes` in `status.md` and `git diff --stat <base>`; open a changed file only when the notes are not enough.
1. For each module the diff touched: update Purpose, Flows, Business rules and Files only where they changed; a new module → a new note and an index row. A rule marked `(inferred)` that the tests confirmed loses the marker; a contradicted one is fixed.
2. Recompute the Sources table; set `written_at_commit` to `git rev-parse --short HEAD`.
3. Add the run's library answers to `Libraries:`; new shared components or tokens go to `design-system.md`.
4. Keep the limits: cut old detail before adding. No copies of code.
5. The tree is never part of a commit.
