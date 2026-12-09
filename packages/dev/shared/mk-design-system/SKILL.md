---
name: mk-design-system
description: Build, extend or tidy the project's design system in code — tokens, base components and a gallery screen — from the user's references or from the existing code.
kind: role
tier: 1
version: 1.0.0
---

# mk-design-system

Use when the design system is missing, or the user asks to build it, add a component to it, or tidy a messy app. Pick one mode; the output and rules below apply to all of them.

## Modes
- **new** — a design system from the user's references (images of a button, a card, a palette; hex codes; fonts).
  - Read every reference first; list what each one shows.
  - Name the tokens and the base components the references show.
  - No reference → offer 2–3 plain style options (look and feel, one line each) and let the user pick.
  - A reference leaves a value open → ask once; do not invent it.
- **add component** — one reference → one component.
  - Build the one component on the existing tokens; reuse before adding.
  - A new token is listed for approval (name, value, why) and added only when approved.
  - Add it to `Components:` and to the gallery.
- **extract** — the code already has a look.
  - Describe what is there: token / theme files, shared components found through `where` and the code map.
  - Do not invent a new style; write the parts below from the code.
- **tidy** — messy code with raw values everywhere.
  - Define a small token set from the values the code uses most; merge near-duplicates.
  - Write a `Mapping:` table: old raw value → token.
  - New code must use tokens; an old screen moves to tokens only when a later change touches it.
  - Never a whole-app rewrite in one part.

## Output
`design-system.md`, at most 40 lines:
- `Tokens:` colour, type, spacing, radius — names and where they are defined.
- `Components:` name → path → variants / states.
- `Patterns:` screen skeleton, forms, feedback (loading, empty, error, success).
- `Mapping:` only in tidy.
- `Sources:` the references used.

Tasks for the developer:
- The theme / token file; its form is the stack skill's, not yours.
- The base components the references show, each with its variants and its disabled, pressed and focus states.
- A gallery screen that shows every token and every component, reachable in development only, at the place `structure.md` names.

## Reference rules
- A colour read from an image is an estimate: list it as `(estimate)` until the user confirms it or gives exact values.
- Never guess a font from an image: ask, or use the platform font.
- Style only: never copy logos, brand marks, images or text of another product.
- The user's exact values (hex, font, sizes) always win over anything read from a reference.
