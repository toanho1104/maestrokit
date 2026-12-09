---
name: nextjs-core
description: Core Next.js rules (version-matched docs first, server/client boundary, secrets, Server Actions, caching, errors, screen states). Project conventions win; these are defaults.
kind: core
tier: 2
version: 1.0.0
detect:
  - { manifest: package.json, dependency: next }
frameworks: [nextjs]
libraries: [next]
inspired_by: [Next.js documentation, nextjs.org/docs (MIT)]
---

# nextjs-core

**Project first.** `.maestrokit/knowledge/structure.md`, the design system and the existing code patterns win. These rules are for the App Router (`app/`); a Pages Router project (`pages/`) follows the `pages/` docs.

## Rules
- **NX-01 Version-matched docs first.** Your memory of Next.js may be out of date: check the installed `next` version; 16.2 or later → search `node_modules/next/dist/docs/llms.txt` by topic and read the matching page before writing Next.js code; older (16.1 and earlier have no bundled docs) → read the page's `.md` URL on nextjs.org/docs. Heed deprecation notices. An error message with a `Learn more` link → read that page.
- **NX-02 Server and client.**
  - Components are Server Components by default. Add `"use client"` only to files that need interaction; the file's imports and the components it renders join the client bundle.
  - Props passed to a Client Component are serialized: pass only the fields it needs.
- **NX-03 Secrets (safety).**
  - Environment variables are server-only by default; a `NEXT_PUBLIC_` value is bundled for the browser, so never put a secret in one.
  - Put data access in modules that start with `import 'server-only'`.
- **NX-04 Server Actions (safety).** An action can be reached by a direct POST. Validate its input and re-check authentication and authorization (ownership) inside every action; a page-level check does not cover it.
- **NX-05 Caching.** It depends on the config: with `cacheComponents` read getting-started/caching (`"use cache"`); without it read guides/caching-without-cache-components. `fetch` is not cached by default. Stream slow data with `loading.js` or `<Suspense>`.
- **NX-06 Errors.**
  - Expected errors are return values (for example with `useActionState`), not thrown.
  - Uncaught errors go to `error.js`; a missing resource uses `notFound()` and `not-found.js`.
- **NX-07 Screen states.** Loading ≠ empty ≠ error. Each has its own view and a way out (retry, back).
- **NX-08 Built-ins.** Images with `next/image` (`<Image>` with `alt`), fonts with `next/font`, links with `next/link`, page metadata with the Metadata API.

## Quick checks before handoff
- The docs page for each Next.js API used was read (NX-01).
- No secret in a `NEXT_PUBLIC_` variable or in Client Component props.
- `"use client"` only on files that need it.
- Every Server Action validates input and checks authentication and authorization.
- Every image has `alt`; loading, empty and error states differ.
- The project's build passes.
