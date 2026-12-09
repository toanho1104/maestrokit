# @maestrokit/core

The shared engine of the maestrokit editions: project detection, the install set and record, the code map, the
knowledge tree helpers, verify, the terminal I/O helpers and the repository checks.

**Internal, bundled into each edition.** This package is private and never published to npm. It has no build of its own: each edition
(today [`maestrokit`](../dev), in `packages/dev`) imports the TypeScript sources by package name and its build
bundles them into the edition's `dist/`, so a published edition is self-contained.

## Layout

```
src/<module>.ts     logic without terminal output
src/schemas/        zod schemas for data from outside
src/code/           source readers of the code map
src/lib/            terminal I/O helpers
src/checks/         repository checks (skill versions)
```

## Importing

One form, in editions and in tests: a subpath per module, with the `.js` suffix of the ESM imports.

```ts
import { buildMap } from '@maestrokit/core/code-map.js';
import { useColor } from '@maestrokit/core/lib/output.js';
```

`exports` maps `./*.js` to `./src/*.ts`, so TypeScript, vitest and tsup read the sources directly. The engine
never imports an edition: the package root, the version and the content folders
(`commands/`, `agents/`, `shared/`, `rules/`, `tech/`) are found from the module URL the edition passes in.

Third-party modules imported here are listed in `dependencies` and must also be `dependencies` of every
edition that bundles the engine (they stay external in the bundle).
