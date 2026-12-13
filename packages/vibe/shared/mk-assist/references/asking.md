# Asking — read when the ready test fails

## What to ask
Ask only what is costly to undo or changes the scope: the kind of app, where the data lives, accounts, money, what the first version holds.
A name, wording, colours or an icon: you choose, and name them as chosen ("Chosen for you") in the spec summary. Never ask what the tree or the code answers.

## First list
Before the first round, list every unclear point, numbered, in one short list. Every point gets a fate before a plan exists:
- asked (in a round),
- moved to a named part,
- left out of the first version (say so).
Each question sits in the latest part that needs it, so an early part is not held back.

## After every round
Run the ready test again, on the answers (an answer can open new points) and on these angles:
- first use and the empty state
- where the user gets in (sign-in or not)
- what is kept after the app closes
- wrong or missing input
- the look, for the first screen only
- new libraries
New points join the list. The count on a `draft` row is an estimate; update it.

## Rounds
- At most 5 questions per round, each with 2–4 options and your recommendation. 3 rounds is the normal size.
- A next round asks only what remains. Each round opens with how many points remain. Still unclear after 3 rounds → keep asking until the ready test passes. Never take a recommendation silently.
- All yes → zero questions: write the spec.
- Request too big for one part → split into small slices first. Only an idea → discuss first (who, problem, success), then plan.
- A plan row holds only what the user said or answered, no guess. A `draft` row says how many points are unclear ("4 points to ask").
- A draft part becomes `ready` and gets a spec only after its own question rounds, also at a go for the next part.
- The plan summary says which part was fully asked about, and that the other parts are asked about before they start.

## How to ask
- Your own question dialog tool, when you have one (name it by its role, never by a tool name): at most 4 questions per call; a fifth goes in a second call of the same round.
- Put the recommended option first and mark it. Several answers possible → a multi-select question. The tool adds free text itself.
- No dialog tool → numbered questions in text, lettered options, and a reply hint such as "answer like 1a, 2b".
