import { defineConfig } from 'tsup';

// Two entries so dist/cli.js holds only the Node guard and loads dist/main.js lazily. No code splitting: the edition
// descriptor is used by both entries, and a shared chunk would give cli.js a static import (it must run on old Node.js).
export default defineConfig({
  entry: { cli: 'src/cli.ts', main: 'src/main.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  splitting: false,
  external: ['./main.js'],
  clean: true,
  sourcemap: false,
  dts: false,
  outDir: 'dist',
  // The engine (packages/core, private, never published) is bundled from its sources: the published package is
  // self-contained. Its third-party imports stay external and are `dependencies` of this package.
  noExternal: [/^@maestrokit\/core(\/|$)/],
});
