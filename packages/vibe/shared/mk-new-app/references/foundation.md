# Foundation — read when the plan of a new app is written

A new app's plan is "create the app" → "foundation" → the features.
The foundation is its own part. It is designed from the whole feature list, not from the first feature.
An existing app gets no foundation part.

## What the foundation designs
- Folder structure.
- Navigation shell.
- Data layer: storage or an API client, and the shared models.
- State approach.
- Libraries.
- Design tokens and base components, through `mk-design-system` in mode new.
- The loading / empty / error pattern.
- Test setup.

## Libraries
Choose in this order: a library already installed, then the stack skill's `references/common-choices.md`, then the current official docs.
Never choose from memory.

## Spec summary
- It shows the design in plain words, with no code.
- It lists every library under "Needs your permission".
- The tester is recommended for this part, with a one-line reason.

## What it records
- `structure.md` and `design-system.md` in the knowledge tree.
- The index `## Shared`.
- One decision row per costly choice.

## Later features
A later feature builds on the foundation.
A feature that needs a new library or a new top-level folder says so in its spec summary under "Needs your permission".
