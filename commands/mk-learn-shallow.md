---
description: Map a project that already has code, cheaply — the knowledge index (one row per module, linked to the generated code map), the structure map and the project's commands (lint, test, typecheck…). No module notes; /mk-learn-deep adds them. Optional.
argument-hint: [modules…]
---

Input: `$ARGUMENTS` (optional module names). The flow rules in `.claude/rules/mk-rules.md` load when the flow touches `.maestrokit/specs/`; they apply until this flow ends. Spec folder: `.maestrokit/specs/<YYYY-MM-DD>-learn/` (`<spec>` below).

This flow writes only `.maestrokit/knowledge/` and `.maestrokit/config.yml` `commands:`: no tester, no code changes, no tests, no module notes.

## 0 · Start (Lead)
- An unfinished learn flow in `.maestrokit/specs/*-learn/status.md` → continue it from its `Next:` line (no question); another unfinished flow → ask once: **continue** it or **start new**.
- New flow: create `<spec>/status.md` first (template below) — that loads the rules.
- Read `.maestrokit/steps/mk-knowledge/SKILL.md` (§Files, §Shared); when `.maestrokit/knowledge/structure.md` does not exist yet, also `.maestrokit/steps/mk-plan/references/structure-first.md`, which builds `structure.md`.

## Steps
| # | Who | Does | Writes |
|---|---|---|---|
| 1 | main · Lead | `npx maestrokit map --top 20` (also writes `code-map/<folder>.md`), folder file counts, `npx maestrokit stale` → propose modules (name, folders, ~files, keywords), the structure map, Shared candidates, and the commands `.maestrokit/config.yml` lacks (`typecheck`, `lint`, `test`, `test_related`, `format`, `install`), each read from the manifest, Makefile or CI config, or `{ skip: <reason> }` | status |
| ◆ | developer | approve the modules, the structure map and each command | status |
| 2 | main · Knowledge keeper | `index.md`: one row per module (purpose, keywords, entry, folders, link `code-map/<folder>.md`; Note `—`), `## Shared`; `structure.md` when approved; the approved commands into `config.yml` `commands:` (only missing keys) | `index.md`, `structure.md`, `config.yml` |
| 3 | main · Lead | report | status |

- **Roles:** gate and report messages start with the role name (`Lead — modules proposed`, `Lead — report`).
- **Already known:** an index row or a command that exists is kept and listed as "already known"; nothing is overwritten.
- **Cost:** read the code map and the manifests, never the source files; a module with more than ~40 files → propose a split at the gate.
- **`Next:` line:** after every step, update `Next: <step> — <what> — read: <files>` in `status.md`.

## Report (step 3)
Modules indexed · already known · Shared lines · structure map written or kept · commands written (and skipped). Next: `/mk-learn-deep <modules>` for notes, or `/mk-feat`. The tree is never part of a commit. Then delete `<spec>` unless `.maestrokit/config.yml` `keepSpecs` keeps it.

## status.md template
```
# <spec id> · /mk-learn-shallow
Input: <modules or "all"> · Base: <sha>
Next: <step> — <what> — read: <files>
| Module | Folders | Files | Status |
|---|---|---|---|
| <m> | <folders> | <n> | todo |
## Commands
## Shared
## Follow-ups
```
Statuses: `todo · in-progress · done · skipped · already known`.
