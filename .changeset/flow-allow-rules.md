---
"maestrokit": patch
---

The flows no longer ask for approval on the read-only commands they run themselves (`git hash-object`, `git rev-parse`, `tail`, `grep`): `init` and `update` add them to the allow rules.
