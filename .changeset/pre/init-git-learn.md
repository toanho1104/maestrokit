---
"maestrokit": minor
---

`init` now needs a git repository (it stops with "run `git init` first" and installs nothing) and no longer detects a stack: it installs only maestrokit's own files, in any folder. Right after the install it offers the learn step — Deep, Shallow or Skip (`--learn deep|shallow|skip`; scripts default to skip): Deep and Shallow build the code map, install the stack skills `detect` suggests (you pick them in a terminal) and print `/mk-learn-deep` or `/mk-learn-shallow` to type in the agent. `.maestrokit/stack.yaml` and the seeded `commands:` are gone; `update` keeps the stack skills of an older install and removes its `stack.yaml`. The README explains the approval prompts the flows trigger.
