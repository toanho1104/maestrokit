---
name: mk-doc
description: Write the project's documents for people — a technical file for engineers and an overview in plain words — from the knowledge tree, in the user's language; update them in place when the code moved on.
kind: role
tier: 1
version: 1.0.1
---

# mk-doc

Use when the user asks for project documentation, or to explain the whole project to others. Never inside a feature, a fix or a part of a run: it is its own job, with no tester and no spec. Output: two Markdown files in the user's project, `docs/technical.md` and `docs/overview.md`, in the user's language (the chat language). Read `references/style.md` before writing a word.

## Sources — read in layers, cheapest first
1. The knowledge tree `.maestrokit/knowledge/`: `index.md`, `structure.md`, `## Shared`, then only the module notes the sections need. No tree → tell the user to run `/mk-learn-shallow` (`$mk-learn-shallow` on Codex); do not run it yourself.
2. The project's decisions, notes and plan (only when the project has them), its README, and the manifests for the stack and its versions; `.maestrokit/config.yml` `commands:` for run and test.
3. A fact the tree lacks → one targeted read (a file or a line range). Still unknown → it goes to the "To confirm" list. Never read the whole code. Never invent a fact, a number, a name or a role.

## Output
`docs/technical.md` — for engineers:
- Purpose · Stack (names and versions) · Structure (a modules table: module, folders, what it does) · How to run and test (the commands from `config.yml`) · Key decisions (one line each, with the reason) · User roles (who the app's users are and what each can do).

`docs/overview.md` — for ordinary readers, no code words:
- What the app does · Who it is for · What each kind of user can do · How it works, in everyday words (a short glossary only when a term cannot be avoided) · What is done and what is planned.

Both files end with `## To confirm`: the facts you could not find, as a short list; omit the section when the list is empty.

## Header and updates
- The first line of each file is a header: `<!-- mk-doc · written at <short sha> · sources: <files and notes read> -->`. The short sha is `git rev-parse --short HEAD`; no git → write `no git`.
- A file already exists → update in place, never start over. Compare its sha with git (`git diff --name-only <sha>..HEAD`), map the changed paths to modules through the knowledge index, and rewrite only the sections of changed modules, plus the header. Every other section stays byte-identical. A sha git does not know → rewrite the whole file.
- Language: keep the language the file is already in; a new file uses the chat language. Code, commands and file names stay as they are.

## Check before you finish
- Every number, name and command traces to a source you read.
- The overview has no code word that the glossary does not explain.
- The prose follows `references/style.md`.

## Report
Plain words, in the chat language: the two files written or updated (`docs/technical.md`, `docs/overview.md`), the "To confirm" items (or "none"), and the minutes it took (now minus the time you started). No commit unless the user asks.
