# Spec — read when a spec is written

## spec.md (≤ 80 lines; the agents never ask back)
```
# <title>
Goal: <one line>
## Cause       (a bug only)
## Inputs      (what the user gave, or none)
## Acceptance criteria
- AC1 Given … When … Then …   (each checkable by a test or a command)
## Tasks
- T1 <change> · files · covers AC1
## Files       new · changed · tests (tester)
## UI          (only with UI: layout and every state — loading, empty, error, success)
## Risks       users of changed exports (`where`)
## Open        assumptions `(assumed)`, or none
```
