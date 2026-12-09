---
name: mk-learn
description: Learn shallow — map an existing project cheaply into the knowledge tree (index, structure, design system draft, project commands); module notes come later, with the flows that touch them.
kind: role
tier: 1
version: 1.1.0
---

# mk-learn

Writes only `.maestrokit/knowledge/` and `.maestrokit/config.yml` `commands:`: no tester, no code changes, no module notes. Follow `.maestrokit/steps/mk-knowledge/SKILL.md` §Files and §Shared.

## Steps
1. `npx maestrokit-vibe detect --json`: a language under `uncovered` has no shipped stack skill → follow `.maestrokit/steps/mk-stack-skill/SKILL.md` without asking (write `<lang>-core` and `<lang>-testing`), then tell the user one plain line: which language, the two skills written, and that they can say "remove them". Then `npx maestrokit-vibe map --top 20` (also writes `code-map/<folder>.md`), folder file counts and `npx maestrokit-vibe stale`. Propose to the user: the modules (name, folders, ~files, keywords), the structure map, Shared candidates, and the commands `config.yml` lacks (`typecheck`, `lint`, `test`, `test_related`, `format`, `install`), each read from the manifest, Makefile or CI config, or `{ skip: <reason> }`.
   A project with screens and no `design-system.md`: also a draft (≤ 40 lines: tokens, shared components, patterns) from the code map and the theme / token files.
2. After the user approves (called by the assistant at the first code request: approve = a clear yes, or a silent "as proposed" when the user is in a hurry): write `index.md` (one row per module: purpose, keywords, entry, folders, link `code-map/<folder>.md`), `## Shared`, `structure.md`, `design-system.md`, and the approved commands into `config.yml` (only missing keys).
3. Report: modules indexed · already known · structure and design system written or kept · commands written or skipped · stack skills written.

## Rules
- Already known (an index row, a command, a file that exists) is kept; nothing is overwritten.
- Read the code map and manifests, never the source files (only theme / token files for the design system). A module over ~40 files → propose a split.
- The tree is never part of a commit.
