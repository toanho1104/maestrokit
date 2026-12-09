---
name: mk-stack-skill
description: Write a small, sourced `<lang>-core` and `<lang>-testing` skill for a language no shipped skill covers — from the official docs read now and the project's own code only.
kind: role
tier: 1
version: 1.0.0
---

# mk-stack-skill

Use when `detect --json` lists a language under `uncovered` and the user did not skip it. Writes two skills into the agent's skills folder (`.claude/skills/`, `.agents/skills/` or `.cursor/skills/`), nothing else.

## Steps
1. **Official docs.** Find the current official docs of the language and of the framework the project uses. Read the pages you need now (style guide, project layout, error handling, the test framework and how to run one) and write down their URLs. Never rely on memory for an API.
2. **The project.** Read only its own code: the manifest, the lint / format config, and 2–3 typical files (one source, one test). Note the conventions you see there.
3. **Write `<lang>-core/SKILL.md`**: code rules — style, structure, errors, the project's conventions.
4. **Write `<lang>-testing/SKILL.md`**: the test framework, where tests live, how to run one test and the suite.
5. **Report** the files written and the sources.

## File format (both skills)
- At most 40 lines each.
- Frontmatter: `name: <lang>-core` (or `<lang>-testing`), `description` (one sentence saying when to read it), `version: 0.1.0`.
- First body line: `<!-- project-made by maestrokit — sources: <urls> -->`, with the URLs from step 1.
- Short rules, one line each, no prose.

## Rules
- Never invent an API, flag or convention: when unsure, leave it out.
- Every rule comes from the docs you read or the code you read; nothing from memory.
- Never overwrite an existing skill of that name — if the folder exists, stop and say so.
- Write no other file and change no code.
- The skills are the project's own: `update` and `uninstall` leave them alone, and the user can delete them any time.
