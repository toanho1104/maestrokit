---
"maestrokit": minor
---

`maestrokit map` now also writes a readable code map, `.maestrokit/knowledge/code-map/<folder>.md`: per file, each export with its signature and the files that use it (JavaScript / TypeScript and Dart). Only the md files whose content changed are rewritten, and `stale` and `where` keep them fresh. `/mk-learn` is split into `/mk-learn-shallow` (knowledge index, structure map and project commands, no notes) and `/mk-learn-deep` (the same plus a note per module you pick); `update` removes the old `/mk-learn`.
