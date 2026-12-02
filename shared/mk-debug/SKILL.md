---
name: mk-debug
description: Steps 1 and 3 of /mk-fix — the Analyst describes the bug in a short bug.md (symptom, steps, expected vs actual, ACs, manual check), the Debugger finds the root cause and the smallest fix.
kind: role
tier: 1
version: 1.1.0
---

# mk-debug

## Step 1 · Analyst — describe the bug
Read (R2): `.maestrokit/knowledge/index.md` → the note of the module the bug is in (relevant sections) → `npx maestrokit where <name>` for names in the report. No code yet, except to answer a specific question (does this screen exist, what does this function return).
Missing information (which screen, which input, how often, which platform) → ask the developer in one batch (≤ 5 questions, each with options and a recommendation). Never guess the expected behavior: it comes from the developer or a business rule (`<m>.BR<n>`). A business rule marked `(inferred)` is unconfirmed (read from code): ask the developer when the request depends on it.

`bug.md` (≤ 60 lines):
```
# <bug> — fix
## Symptom
## Steps to reproduce
1. …
## Expected / Actual
Expected: … · Actual: …
## Related rules
<m>.BR<n> or "none in the knowledge tree"
## Acceptance criteria
- AC1 Given … When … Then … (the expected behavior; the tester turns each into a failing test)
## Manual check
Steps the developer runs in the real environment — only for ACs a test cannot reproduce (look of the UI, device only, timing).
```

## Step 3 · Debugger — cause and fix
- Start from the reproduction (`test-report.md` §Written): read the failing test output, then follow the code in layers — module note → `npx maestrokit where <name>` → only the functions on the failing path. Never scan the project.
- Find the **root cause**, not the place the symptom shows. Check it explains every AC; one cause that explains only part → keep looking.
- Smallest fix that removes the cause; no refactor, no clean-up outside it (→ Follow-ups).
- Every export the fix changes → `npx maestrokit where <name>` → list its users (the tester re-runs their tests).
- New behavior instead of a bug, or a fix bigger than a bug fix (new module, new dependency, > ~5 files) → say so at the gate and recommend `/mk-feat`; the developer decides.

Append to `bug.md`:
```
## Cause
<file:line> — <why it breaks>, one line per cause
## Fix
- T1 <change> · files · covers AC1
## Risks
users of changed exports · what could break
```
