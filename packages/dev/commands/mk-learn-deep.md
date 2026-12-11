---
description: Build the knowledge tree up front for a project that already has code — everything /mk-learn-shallow does, then a short note per module you pick (flows, business rules, files). Optional; /mk-feat and /mk-fix still grow the tree as they go.
disable-model-invocation: true
argument-hint: [modules…]
---

Input: `$ARGUMENTS` (optional module names). The flow rules in `.claude/rules/mk-rules.md` load when the flow touches `.maestrokit/specs/`; they apply until this flow ends. Spec folder: `.maestrokit/specs/<YYYY-MM-DD>-learn/` (`<spec>` below).

This flow writes only `.maestrokit/knowledge/` and `.maestrokit/config.yml` `commands:`: no tester, no code changes, no tests.

## 0 · Start (Lead)
Read `.claude/commands/mk-learn-shallow.md` and run its step 0, step 1 (including `npx maestrokit detect --json` and its `uncovered` languages) and gate (including its `Stack skill —` choice, followed by `.maestrokit/steps/mk-stack-skill/SKILL.md` on option 2), skipping what already exists; at the same gate the developer also picks the modules that get a note (all / some / the input's). Also read `.maestrokit/steps/mk-knowledge/SKILL.md` §Learn. Write `/mk-learn-deep` in the status title.

## Steps after the gate
| # | Who | Does | Writes |
|---|---|---|---|
| 2 | main · Knowledge keeper | shallow's step 2 (index rows, Shared, structure map, design system, commands) | `index.md`, `structure.md`, `design-system.md`, `config.yml` |
| 3 | main · Knowledge keeper | one picked module at a time: note + index row Note link; mark the module `done` in status before the next | `modules/<m>.md`, `index.md` |
| 4 | main · Lead | report | status |

- **Stack skill gate:** for each `uncovered` language the same choice as shallow: `Stack skill — <lang>: (1) skip (not recommended) (2) write <lang>-core + <lang>-testing (recommended, default) (3) outside skill`.
- **Already known:** a module with a note that `stale` does not flag is skipped and listed as "already known"; a stale one is refreshed.
- **Cost:** per module read its `code-map/<folder>.md` first, then only its entry files (`npx maestrokit where <name>` for who uses what), more only to answer a question the note needs; never every file.
- **Inferred rules:** a business rule read from code is written `<m>.BR<n> … (inferred)` — nobody confirmed it yet.
- **Resume:** stopping keeps the finished notes; the next `/mk-learn-deep` continues with the modules not `done`. After every module, update `Next: 3 — <module> — read: <files>` in `status.md`.

## Report (step 4)
Shallow's report (stack skill files written or the choice) · notes written · already known · skipped (and why) · number of `(inferred)` rules. The tree is never part of a commit. Then delete `<spec>` unless `.maestrokit/config.yml` `keepSpecs` keeps it.
