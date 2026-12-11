---
description: Map a project that already has code, cheaply — the knowledge index (one row per module, linked to the generated code map), the structure map, a design-system draft when the project has screens, and the project's commands (lint, test, typecheck…). No module notes; /mk-learn-deep adds them. Optional.
disable-model-invocation: true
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
| 1 | main · Lead | `npx maestrokit detect --json` (an `uncovered` language has no shipped stack skill), `npx maestrokit map --top 20` (also writes `code-map/<folder>.md`), folder file counts, `npx maestrokit stale` → propose modules (name, folders, ~files, keywords), the structure map, Shared candidates, and the commands `.maestrokit/config.yml` lacks (`typecheck`, `lint`, `test`, `test_related`, `format`, `install`), each read from the manifest, Makefile or CI config, or `{ skip: <reason> }`; when the project has screens (theme / token files or screen / component folders) and `.maestrokit/knowledge/design-system.md` does not exist, a `design-system.md` draft (≤ 40 lines: tokens, shared components, patterns) from the code map plus the theme / token files | status |
| ◆ | developer | approve the modules, the structure map, the design system and each command; for each `uncovered` language also `Stack skill — <lang>: (1) skip (not recommended) (2) write <lang>-core + <lang>-testing (recommended, default) (3) outside skill` | status |
| 2 | main · Knowledge keeper | on stack skill option (2): follow `.maestrokit/steps/mk-stack-skill/SKILL.md` for that language; `index.md`: one row per module (purpose, keywords, entry, folders, link `code-map/<folder>.md`; Note `—`), `## Shared`; `structure.md` and `design-system.md` when approved; the approved commands into `config.yml` `commands:` (only missing keys) | `index.md`, `structure.md`, `design-system.md`, `config.yml` |
| 3 | main · Lead | report | status |

- **Roles:** gate and report messages start with the role name (`Lead — modules proposed`, `Lead — report`).
- **Already known:** an index row, a command or `design-system.md` that exists is kept and listed as "already known"; nothing is overwritten.
- **Cost:** read the code map and the manifests, never the source files (only the theme / token files for the design system, never every component file); a module with more than ~40 files → propose a split at the gate.
- **`Next:` line:** after every step, update `Next: <step> — <what> — read: <files>` in `status.md`.

## Report (step 3)
The report names the stack skill files written, or the choice made.
Modules indexed · already known · Shared lines · structure map written or kept · design system: written / kept (already known) / none (no screens) / declined · commands written (and skipped) · stack skill: files written or the choice made (skip / outside skill). Next: `/mk-learn-deep <modules>` for notes, or `/mk-feat`. The tree is never part of a commit. Then delete `<spec>` unless `.maestrokit/config.yml` `keepSpecs` keeps it.

## status.md template
```
# <spec id> · /mk-learn-shallow
Input: <modules or "all"> · Base: <sha>
Next: <step> — <what> — read: <files>
| Module | Folders | Files | Status |
|---|---|---|---|
| <m> | <folders> | <n> | todo |
## Commands
## Design system
## Shared
## Follow-ups
```
Statuses: `todo · in-progress · done · skipped · already known`.
