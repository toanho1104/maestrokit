# UI design (requirements with `## UI`)
Read by `mk-plan` only when `requirements.md` has `## UI`. The result is a `## UI` section in `plan.md`, so every screen is designed before tests and code, and screens stay consistent as the app grows.

## Read
- `requirements.md` `## UI`: screens, states, design source.
- `.maestrokit/knowledge/design-system.md`: tokens, shared components, patterns (missing → the design-system item below).
- A design source in the requirements (design file, screenshot, an existing screen to copy) is followed exactly; anything it leaves open → ask (R1).
- No design source → propose a design consistent with the design system: its tokens, components and patterns first, something new only when nothing fits.

## `## UI` in plan.md
Per screen, at most 8 lines; the `## UI` section does not count toward `plan.md`'s 80-line limit:
```
## UI
### <screen>
Layout: top to bottom — <header> · <content> · <actions>
Components: reused <name> (<path>) · new shared <name> (<path>) · screen-only <name>
Tokens: <colour, spacing, type, radius tokens by name>
States: loading → … · empty → … · error → … · success → …
Accessibility: <label of every control and image without text>
Dark mode: <what changes>
```
- Layout: the order of the parts top to bottom, with what scrolls and what stays fixed.
- Components: find the ones to reuse with `npx maestrokit where <name>` and give name and path (R3).
- A new shared component only when two or more screens need it; anything else stays screen-only, next to its screen.
- Tokens: name the tokens used — no raw values (colours, sizes, spacing). A missing token → propose it as a new token.
- States: what the user sees in each state the requirements name (loading, empty, error, success), and how to leave it (retry, back).
- Accessibility: labels for controls and for images that carry meaning.
- Dark mode: only when the app has it — say what differs from the light theme.
- New shared components and new tokens are listed at gate ②.

## Design-system item (first UI feature only)
`design-system.md` missing, or a request to build, add to or tidy the design system → follow `.maestrokit/steps/mk-design-system/SKILL.md` (modes new · add component · extract · tidy). The draft `design-system.md` (≤ 40 lines; `/mk-learn-shallow` can build it up front) goes in the spec folder, next to `plan.md`, shown at gate ②. Extract, in short:
1. From the existing code: the token / theme files, and the shared components found through the code map (`code-map/`) and `npx maestrokit where <name>`. Describe what is there; do not invent a new style.
2. Write three parts: `Tokens:` (colour, spacing, type, radius — names and where they are defined) · `Components:` (name → path → use) · `Patterns:` (screen skeleton, forms, feedback: loading, empty, error, success messages).
3. An empty project → take the tokens and components from the design source; no design source → ask for the base choices once (R1).
4. The developer approves the draft at gate ②; at step 6 `mk-knowledge` moves it into `.maestrokit/knowledge/` (writes `design-system.md` there, deletes the draft) and adds new shared components and tokens after later flows.
