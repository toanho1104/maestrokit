---
"maestrokit": patch
---

`/mk-feat` and `/mk-fix` now start one `mk-tester` per flow and keep sending it the later steps instead of starting a fresh tester each time; if the tester cannot be reached or its context is too large, a fresh one reads `test-report.md` and takes over.
