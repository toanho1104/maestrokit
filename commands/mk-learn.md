---
description: Build the knowledge tree up front for a project that already has code — you pick the modules, the agent writes a short note per module, the structure map and the shared helpers list. Optional; /mk-feat and /mk-fix still grow the tree as they go.
argument-hint: [modules…]
---

Input: `$ARGUMENTS` (optional module names). The flow rules in `.claude/rules/mk-rules.md` load when the flow touches `.maestrokit/specs/`; they apply until this flow ends. Spec folder: `.maestrokit/specs/<YYYY-MM-DD>-learn/` (`<spec>` below).

This flow writes only `.maestrokit/knowledge/`: no tester, no code changes, no tests.

## 0 · Start (Lead)
- An unfinished `/mk-learn` in `.maestrokit/specs/*-learn/status.md` → continue it with the modules not `done` (no question); another unfinished flow → ask once: **continue** it or **start new**.
- New flow: create `<spec>/status.md` first (template below) — that loads the rules.
- Read `.claude/skills/mk-knowledge/SKILL.md` (§Files, §Shared, §Learn); when `.maestrokit/knowledge/structure.md` does not exist yet, also `.claude/skills/mk-plan/references/structure-first.md`, which builds `structure.md`.

## Steps
| # | Who | Does | Writes | Skill |
|---|---|---|---|---|
| 1 | main · Lead | `npx maestrokit map --top 20`, folder file counts, `npx maestrokit stale` → propose modules (name, folders, ~files), the structure map, Shared candidates | status | `mk-knowledge` |
| ◆ | developer | pick the modules (all / some / the input's), approve the structure map | status | — |
| 2 | main · Knowledge keeper | one module at a time: note + index row with keywords; mark the module `done` in status before the next | `modules/<m>.md`, `index.md` | `mk-knowledge` §Learn |
| 3 | main · Knowledge keeper | `## Shared` in `index.md`; `structure.md` when approved | `index.md`, `structure.md` | `mk-knowledge` §Shared |
| 4 | main · Lead | report | status | — |

- **Roles:** gate and report messages start with the role name (`Lead — modules proposed`, `Lead — report`).
- **Already known:** a module with a note that `stale` does not flag is skipped and listed as "already known"; a stale one is refreshed.
- **Cost:** per module read only its entry files and exports (`npx maestrokit where <name>` for who uses what), more only to answer a question the note needs; never every file. A module with more than ~40 files → propose a split at the gate.
- **Inferred rules:** a business rule read from code is written `<m>.BR<n> … (inferred)` — nobody confirmed it yet.
- **Resume:** stopping keeps the finished notes; the next `/mk-learn` continues with the modules not `done`.
- **`Next:` line:** after every module, update `Next: 2 — <module> — read: <files>` in `status.md`.

## Report (step 4)
Modules written · already known · skipped (and why) · number of `(inferred)` rules · Shared lines · structure map written or kept. The tree is never part of a commit. Then delete `<spec>` unless `.maestrokit/config.yml` `keepSpecs` keeps it.

## status.md template
```
# <spec id> · /mk-learn
Input: <modules or "all"> · Base: <sha>
Next: <step> — <what> — read: <files>
| Module | Folders | Files | Status |
|---|---|---|---|
| <m> | <folders> | <n> | todo |
## Shared
## Follow-ups
```
Statuses: `todo · in-progress · done · skipped · already known`.
