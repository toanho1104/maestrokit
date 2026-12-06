---
"maestrokit": minor
---

Step 1 of `/mk-feat` and `/mk-fix` now checks that the request fits the command: a bug sent to `/mk-feat` (or new behavior sent to `/mk-fix`) is recommended to the other flow, and you choose to switch or keep going. A request with several features is split in dependency order into `.maestrokit/backlog.md` (approved at the first gate); each run builds one, and `/mk-feat` with no description starts the next open one. Clarifying questions come in rounds of at most 5 (at most 17 in total), each round only asking what the previous answers raised.
