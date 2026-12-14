# Undo — read when the user asks to undo

## Go back
The user says undo, go back, revert… in any wording:
1. List the last parts from `git log --format='%h · %s · %ad' --date=short -n 8`; the user picks one, default the last.
2. `git revert --no-edit <sha>` (a new commit). Never `reset --hard`, never force. Conflict → `git revert --abort`, say that nothing changed and why.
3. Note the revert in `.maestrokit/notes/` and the plan row; mark the knowledge notes of the reverted modules stale (refresh them at the next part that touches them). `.maestrokit/` is outside git: a revert rewinds code only.
