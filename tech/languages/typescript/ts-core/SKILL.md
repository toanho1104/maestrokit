---
name: ts-core
description: Core TypeScript rules for any .ts/.tsx file (types, narrowing, assertions, imports, errors). Project conventions win; these are defaults.
kind: core
tier: 2
version: 1.1.0
detect:
  - { files: [.ts, .tsx, .mts, .cts], min_share: 10 }
language: typescript          # any framework using TypeScript
libraries: [typescript]
inspired_by: [Google TypeScript Style Guide (CC-BY 3.0), wshobson/agents typescript-pro (MIT)]
---

# ts-core

**Project first.** Follow `tsconfig.json`, the lint config and `.maestrokit/knowledge/structure.md`. These rules apply only where the project says nothing.

## Rules
- **TS-01 Keep strict.** Never relax `strict` or other compiler flags. No `// @ts-ignore`. If a suppression is truly needed, use `// @ts-expect-error <reason>`.
- **TS-02 No `any`.** For data of unknown shape use `unknown`, then narrow it with a type guard, `in`, `typeof` or a schema.
- **TS-03 Assertions are a last resort.**
  - Use `as` and the non-null `!` only with an obvious reason, stated in a short comment.
  - Prefer annotations (`const x: Foo = …`) over `as Foo` on object literals.
  - For a double cast, go through `unknown`, never `any`.
- **TS-04 Model states as unions.** For values with several shapes, use a discriminated union (`{ status: 'loading' } | { status: 'error'; error: ApiError } | { status: 'ready'; data: T }`). Handle every case; end the `switch` with an exhaustive `never` check.
- **TS-05 Type-only imports.** Use `import type { Foo }` (or `import { type Foo, bar }`) for symbols used only as types.
- **TS-06 Errors.** Throw `Error` or a subclass, never strings or plain objects. Wrap with `{ cause }` when rethrowing. An empty `catch` needs a comment saying why.
- **TS-07 Validate at boundaries.** Check data from outside (API responses, storage, deep links, params) at the boundary, with the project's schema tool if it has one (e.g. zod). Inside the app, trust the types.
- **TS-08 Exports.** Follow the project. If it has no convention, use named exports and export only what other modules use.

## Quick checks before handoff
- [ ] No new `any`, `@ts-ignore`, or unexplained `as` / `!`
- [ ] `tsc --noEmit` shows no new errors in changed files
- [ ] Every union `switch` is exhaustive

## References (open only when needed)
- `references/patterns.md`: discriminated union + exhaustive switch, type guards, `satisfies` for config objects.
